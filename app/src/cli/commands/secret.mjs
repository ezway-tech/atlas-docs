import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { inspectLibrary } from '../../library/inspect.mjs';
import * as vault from '../../library/vault.mjs';

const usage =
  'atlas-docs secret init|list|add|edit|show|delete|backup|restore [ID, key or backup path] [--project PATH] [--editor]';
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
export async function runSecret(args) {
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
  async function ask(prompt, hidden = false) {
    const output = hidden
      ? new Writable({
          write(_chunk, _enc, cb) {
            cb();
          },
        })
      : process.stdout;
    const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
    const ctrl = new AbortController();
    rl.on('SIGINT', () => ctrl.abort());
    if (hidden) process.stdout.write(prompt);
    try {
      return await rl.question(hidden ? '' : prompt, { signal: ctrl.signal });
    } finally {
      rl.close();
      if (hidden) console.log();
    }
  }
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
    if (session.backupFailed) console.error('Automatic vault backup failed. Export an encrypted backup manually.');
  }
}
