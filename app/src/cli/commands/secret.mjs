import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { inspectLibrary } from '../../library/inspect.mjs';
import * as vault from '../../library/vault.mjs';
import { parseArgs } from 'node:util';
import { check, failure, success, run } from './secret-agent.mjs';
import { libraryIdentityKey } from '../../library/user-registry.mjs';
import { requestSession, startSession } from './secret-session.mjs';

const usage = `atlas-docs secret COMMAND [--project PATH]
  unlock [--allow-read] [--allow-write]    Keep this terminal open (15 min idle timeout)
  status | lock
  list | search QUERY                    [--category NAME] [--tag TAG ...]
  ref ID | get ID                        Use an ID or unique key. get requires read access
  add --stdin                            JSON: key, value, optional category and tags
  edit ID --stdin                        JSON: revision from list and changed fields
  delete ID                              Full access token or terminal approval
  run --env NAME=ID [--env NAME=ID ...] -- PROGRAM [ARGS...]
Agent options: --json (except run), --non-interactive (fail if approval needed)
Set ATLAS_TOKEN from Secret Manager > Access Tokens for non-interactive use.
Writes require full access or --allow-write and support --dry-run.
Interactive: init | list | add [KEY] | edit ID | show ID | delete ID | backup PATH | restore PATH
Use --editor with interactive add or edit.`;
const prefix = 'atlas-secret-' + (process.getuid?.() ?? 'user') + '-';
const fail = (message) => {
  throw Error(message);
};
const clean = (s) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
async function cleanup() {
  for (const name of await fs.readdir(os.tmpdir())) {
    if (!name.startsWith(prefix)) continue;
    const match = /^(\d+)-[A-Za-z0-9]{6}$/.exec(name.slice(prefix.length));
    if (!match) continue;
    try {
      process.kill(Number(match[1]), 0);
      continue;
    } catch (e) {
      if (e.code !== 'ESRCH') continue;
    }
    const dir = path.join(os.tmpdir(), name);
    const st = await fs.lstat(dir);
    if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) continue;
    const file = path.join(dir, 'record.json');
    await fs.rm(file, { force: true });
    await fs.rmdir(dir).catch(() => console.error('Check leftover editor files in ' + dir));
  }
}
export async function editExternal(record, ask) {
  console.error(
    'WARNING: plaintext temporary JSON. Editor history, backups or a crash may leave readable copies.',
  );
  if ((await ask('Type EDIT to proceed: ')) !== 'EDIT') return;
  const command = process.env.VISUAL || process.env.EDITOR || 'code --wait';
  let [exe, ...args] = (command.match(/"[^"]+"|[^\s]+/g) || []).map((s) => s.replace(/^"|"$/g, ''));
  if (!exe) fail('Set VISUAL to an editor that waits for the file to close.');
  if (/(^|[\\/])code(\.exe)?$/i.test(exe) && !args.includes('--wait')) args.push('--wait');
  // On Windows the code command is a .cmd wrapper. Launch the native CLI
  // without a shell so neither paths nor user options can become commands.
  let env = process.env;
  if (process.platform === 'win32' && /^code(?:\.cmd)?$/i.test(exe)) {
    const wrapper = execFileSync('where.exe', ['code.cmd'], { encoding: 'utf8' }).split(/\r?\n/)[0];
    const home = path.resolve(path.dirname(wrapper), '..');
    exe = path.join(home, 'Code.exe');
    if (!args.includes('--wait')) args.push('--wait');
    args.unshift(path.join(home, 'resources', 'app', 'out', 'cli.js'));
    env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix + process.pid + '-'));
  const file = path.join(dir, 'record.json');
  let child,
    cancelled = false;
  function cancel() {
    cancelled = true;
    child?.kill();
  }
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    if (process.platform === 'win32') {
      const sid = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).match(
        /S-1-[0-9-]+/,
      )?.[0];
      if (!sid) fail('Cannot secure editor directory');
      execFileSync('icacls.exe', [dir, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F']);
    } else await fs.chmod(dir, 0o700);
    const { revision, ...data } = record;
    const original = JSON.stringify(data, null, 2);
    await fs.writeFile(file, original, { flag: 'wx', mode: 0o600 });
    while (!cancelled) {
      const status = await new Promise((resolve, reject) => {
        child = spawn(exe, [...args, file], { stdio: 'inherit', shell: false, env });
        child.once('error', () =>
          reject(Error('Editor failed. Set VISUAL to a native executable with a wait option.')),
        );
        child.once('exit', resolve);
      });
      child = null;
      if (cancelled || status !== 0) return;
      const st = await fs.lstat(file);
      if (!st.isFile() || st.nlink !== 1 || st.size > 2097152) fail('Invalid editor file');
      const raw = await fs.readFile(file, 'utf8');
      if (raw === original) return;
      try {
        const next = JSON.parse(raw);
        if (next.id !== record.id) fail('ID changed');
        vault.validateRecord(next);
        return { ...next, revision };
      } catch {
        if ((await ask('Invalid JSON or fields. Retry? [y/N] ')) !== 'y') return;
      }
    }
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
export async function promptRecord(record, ask) {
  const next = { ...record };
  for (const field of ['key', 'category', 'tags']) {
    const value = await ask(field + ' (Enter keeps, - clears): ');
    if (value) next[field] = value === '-' ? '' : value;
  }
  if (record.revision && (await ask('Replace value? [y/N] ')) !== 'y') return next;
  const lines = [];
  for (;;) {
    const line = await ask('Value (hidden, . ends, .. for a literal dot): ', true);
    if (line === '.') break;
    lines.push(line.startsWith('..') ? line.slice(1) : line);
  }
  return { ...next, value: lines.join('\n') };
}
async function ask(prompt, hidden = false, stream = process.stdout) {
  const output = hidden
    ? new Writable({
        write(_chunk, _enc, cb) {
          cb();
        },
      })
    : stream;
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const ctrl = new AbortController();
  rl.on('SIGINT', () => ctrl.abort());
  if (hidden) stream.write(prompt);
  try {
    return await rl.question(hidden ? '' : prompt, { signal: ctrl.signal });
  } finally {
    rl.close();
    if (hidden) stream.write('\n');
  }
}
async function interactive(args) {
  if (!args.length || args.includes('--help')) return console.log(usage);
  const index = args.indexOf('--project');
  const project = index < 0 ? process.cwd() : args.splice(index, 2)[1];
  const editor = args.includes('--editor');
  const [op, target, ...extra] = args.filter((x) => x !== '--editor');
  if (
    !project ||
    extra.length ||
    (editor && !['edit', 'add'].includes(op)) ||
    !['init', 'list', 'add', 'edit', 'show', 'delete', 'backup', 'restore'].includes(op) ||
    (!target && !['init', 'list', 'add'].includes(op))
  )
    fail(usage);
  if (!process.stdin.isTTY || !process.stdout.isTTY) fail('Use an interactive terminal.');
  const root = await fs.realpath(project);
  const projectState = (await inspectLibrary(root)).state;
  if (
    projectState !== 'ready' &&
    !(projectState === 'folder-readonly' && ['list', 'show', 'backup'].includes(op))
  )
    fail('Select an initialized Atlas project with appropriate permissions.');
  await cleanup();
  const password = await ask('Master password (hidden): ', true);
  if (
    op === 'init' &&
    (password.length < 12 || password !== (await ask('Repeat (12+ characters, no recovery): ', true)))
  )
    fail('Invalid or mismatched password.');
  let archive;
  if (op === 'restore') {
    try {
      archive = JSON.parse(await fs.readFile(target, 'utf8'));
    } catch {
      fail('Cannot read encrypted backup.');
    }
  }
  const session =
    op === 'init'
      ? await vault.initialize(root, password)
      : op === 'restore'
        ? await vault.restore(root, password, archive)
        : await vault.unlock(root, password, projectState === 'ready');
  try {
    if (['init', 'restore'].includes(op)) return console.log('OK');
    if (op === 'backup')
      return await fs.writeFile(target, JSON.stringify(await vault.backup(root, session)), {
        mode: 0o600,
        flag: 'wx',
      });
    const list = await vault.list(root, session);
    if (op === 'list')
      return console.table(
        list.map((r) => ({ id: r.id, key: clean(r.key), category: clean(r.category), tags: clean(r.tags) })),
      );
    let record = {
      id: randomUUID(),
      key: target || '',
      value: '',
      category: '',
      tags: '',
    };
    if (op !== 'add') {
      const found = list.filter((r) => r.id === target || r.key === target);
      if (found.length !== 1) fail('Use a unique key or ID.');
      record = await vault.get(root, session, found[0].id);
    }
    if (record.file && (op === 'edit' || op === 'show'))
      fail('Open this file in Secret Manager to download or replace it.');
    if (op === 'show') {
      if ((await ask('Print plaintext to terminal? [y/N] ')) === 'y')
        console.log(JSON.stringify(record, null, 2));
      return;
    }
    if (op === 'delete') {
      if ((await ask('Delete? [y/N] ')) === 'y') await vault.save(root, session, record, true);
      return;
    }
    const next = editor ? await editExternal(record, ask) : await promptRecord(record, ask);
    if (next) console.log('Saved', await vault.save(root, session, next));
  } finally {
    session.key.fill(0);
    if (session.backupFailed)
      console.error('Automatic vault backup failed. Export an encrypted backup manually.');
  }
}

function display(op, result, json) {
  const { exit, ...body } = result;
  if (exit !== undefined) process.exitCode = exit;
  if (json) return console.log(JSON.stringify(body));
  if (!body.ok) return console.error(body.error.message);
  for (const message of body.warnings || []) console.error(message);
  if (op === 'get') process.stdout.write(body.data.value);
  else if (op === 'ref') console.log(body.data.ref);
  else if (Array.isArray(body.data))
    console.table(
      body.data.map((r) => ({ ...r, key: clean(r.key), category: clean(r.category), tags: clean(r.tags) })),
    );
  else if (op !== 'run') console.log(JSON.stringify(body.data, null, 2));
}

async function unlockTerminal(root, permissions, json) {
  check(process.stdin.isTTY && process.stdout.isTTY, 'denied');
  const { state } = await inspectLibrary(root);
  check(state === 'ready' || state === 'folder-readonly', 'missing');
  check(!permissions.write || state === 'ready', 'readonly');
  const session = await vault.unlock(
    root,
    await ask('Master password (hidden): ', true, process.stderr),
    state === 'ready',
  );
  let rl, active, server;
  async function approve(label, signal) {
    if (active || signal.aborted || !rl || rl.line) return false;
    active = true;
    try {
      return (await rl.question(label + '\nType YES to approve: ', { signal })) === 'YES';
    } catch {
      return false;
    } finally {
      active = false;
    }
  }
  const stop = () => void server?.close();
  try {
    server = await startSession(root, session, permissions, approve);
    rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true, historySize: 0 });
    rl.on('SIGINT', stop);
    rl.on('close', stop);
    for (const event of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(event, stop);
    display('unlock', success(server.status(), session), json);
    console.error('Vault unlocked. Approve only trusted commands. Press Ctrl+C to lock.');
    await server.done;
  } finally {
    for (const event of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.off(event, stop);
    rl?.close();
    await server?.close();
    session.key.fill(0);
  }
}

async function readInput() {
  check(!process.stdin.isTTY);
  let raw = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    raw += chunk;
    check(Buffer.byteLength(raw) <= 1024 * 1024);
  }
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw Error('invalid');
  }
}

const flag = { type: 'boolean' },
  string = { type: 'string' },
  multi = { type: 'string', multiple: true };
const options = {
  project: string,
  json: flag,
  'non-interactive': flag,
  'allow-read': flag,
  'allow-write': flag,
  stdin: flag,
  'dry-run': flag,
  category: string,
  tag: multi,
  env: multi,
  editor: flag,
};
export async function runSecret(args) {
  const split = args.indexOf('--');
  const prefixArgs = split < 0 ? args : args.slice(0, split);
  if (!args.length || prefixArgs.includes('--help')) return console.log(usage);
  let json = prefixArgs.includes('--json');
  try {
    let parsed;
    try {
      parsed = parseArgs({ args: prefixArgs, options, allowPositionals: true, tokens: true });
    } catch {
      throw Error('invalid');
    }
    const { values: v, positionals, tokens } = parsed;
    json = !!v.json;
    const [op, target] = positionals;
    const usingToken = process.env.ATLAS_TOKEN !== undefined;
    const legacy = !usingToken &&
      ['init', 'show', 'backup', 'restore', 'add', 'edit', 'delete', 'list'].includes(op) &&
      Object.keys(v).every((k) => ['project', 'editor'].includes(k)) &&
      split < 0;
    if (legacy && (!['list', 'delete'].includes(op) || v.editor)) {
      check(process.stdin.isTTY && process.stdout.isTTY, 'denied');
      return interactive([
        ...positionals,
        ...(v.editor ? ['--editor'] : []),
        ...(v.project !== undefined ? ['--project', v.project] : []),
      ]);
    }
    const allowed = {
      unlock: ['allow-read', 'allow-write'],
      status: [],
      lock: [],
      list: ['category', 'tag'],
      search: ['category', 'tag'],
      ref: [],
      get: [],
      add: ['stdin', 'dry-run'],
      edit: ['stdin', 'dry-run'],
      delete: ['dry-run'],
      run: ['env'],
    };
    check(Object.hasOwn(allowed, op));
    const seen = new Set();
    for (const t of tokens.filter((t) => t.kind === 'option')) {
      check(!seen.has(t.name) || options[t.name].multiple);
      seen.add(t.name);
      check(['project', 'json', 'non-interactive', ...allowed[op]].includes(t.name));
    }
    check(positionals.length === (['search', 'ref', 'get', 'edit', 'delete'].includes(op) ? 2 : 1));
    check((target === undefined || target.trim()) && (op === 'run') === (split >= 0));
    check(op !== 'run' || !json);
    if (split >= 0) check(v.env?.length && args.length > split + 1);
    check(!['add', 'edit'].includes(op) || v.stdin);
    check(v.project !== '');
    const root = await fs.realpath(v.project ?? process.cwd()).catch(() => fail('missing'));
    if (usingToken) check(!['unlock', 'lock'].includes(op), 'denied');
    if (op === 'unlock') {
      check(!v['non-interactive'], 'denied');
      return await unlockTerminal(root, { read: !!v['allow-read'], write: !!v['allow-write'] }, json);
    }
    const req = {
      op,
      target,
      category: v.category,
      tag: v.tag,
      dryRun: v['dry-run'],
      nonInteractive: v['non-interactive'],
    };
    if (op === 'run') Object.assign(req, { env: v.env, command: args.slice(split + 1), cwd: process.cwd() });
    if (v.stdin) req.input = await readInput();
    if (usingToken) return display(op, await withAccessToken(req, v.project ? root : null), json);
    let result = await requestSession(root, req);
    if (!result && legacy && process.stdin.isTTY && process.stdout.isTTY)
      return interactive([...positionals, '--project', root]);
    if ((!result || result.error?.code === 'VAULT_LOCKED') && ['lock', 'status'].includes(op))
      result = success({ unlocked: false, project: root });
    check(result, 'locked');
    display(op, result, json);
  } catch (e) {
    display('', failure(e), json);
  }
}

async function withAccessToken(req, root) {
  const value = process.env.ATLAS_TOKEN;
  const { port, project, key } = vault.parseAccessToken(value);
  key.fill(0);
  check(!root || libraryIdentityKey(root) === project, 'auth');
  async function send(body) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/api/secrets/token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { 'x-atlas-token': '1', authorization: 'Bearer ' + value, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 403 && !response.headers.get('content-type')) return failure(Error('auth'));
      const result = await response.json();
      if (result.error?.code === 'AUTH_FAILED')
        result.error.message = 'Invalid, expired or revoked ATLAS_TOKEN. Check the active project.';
      return result;
    } catch {
      throw Error('unavailable');
    }
  }
  if (req.op !== 'run') return send(req);
  const result = await send({ op: 'list' });
  if (!result.ok) return result;
  return run(req, target => {
    const rows = result.data.filter(row => row.id === target || row.key === target);
    check(rows.length, 'missing');
    check(rows.length === 1, 'conflict');
    return rows[0];
  }, async target => {
    const response = await send({ op: 'get', target });
    check(response.ok, 'denied');
    return response.data;
  }, async () => {}, ({stream, bytes}) => process[stream].write(Buffer.from(bytes, 'base64')),
  new AbortController().signal);
}
