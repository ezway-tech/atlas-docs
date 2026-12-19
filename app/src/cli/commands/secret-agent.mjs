import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import * as vault from '../../library/vault.mjs';
import { inspectLibrary } from '../../library/inspect.mjs';

const errors = {
  invalid: [2, 'INVALID_INPUT', 'Invalid arguments or record. See atlas-docs secret --help.'],
  locked: [3, 'VAULT_LOCKED', 'Use Secret Manager > Agent Access or run atlas-docs secret unlock.'],
  denied: [4, 'ACCESS_DENIED', 'Permission or interactive approval required.'],
  auth: [4, 'AUTH_FAILED', 'Unable to unlock vault.'],
  readonly: [4, 'READ_ONLY', 'Project is read-only.'],
  missing: [5, 'NOT_FOUND', 'Project or entry not found.'],
  conflict: [6, 'CONFLICT', 'Session exists, key is ambiguous or revision changed.'],
  failed: [1, 'FAILED', 'Secret operation failed.'],
};
export function failure(error) {
  const [exit, code, message] = Object.hasOwn(errors, error?.message) ? errors[error.message] : errors.failed;
  return { ok: false, error: { code, message }, exit };
}
export function check(condition, reason = 'invalid') {
  if (!condition) throw Error(reason);
}
export const warning = 'Automatic vault backup failed. Export an encrypted backup manually.';
export function success(data, session) {
  return { ok: true, data, warnings: session?.backupFailed ? [warning] : [] };
}
const fold = (s) => s.trim().toLowerCase();
const meta = ({ id, key, category, tags, revision }) => ({
  id,
  key,
  category,
  tags,
  revision,
  ref: '[[secret:' + id + ']]',
});
const visible = (s) =>
  JSON.stringify(s).replace(
    /[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16),
  );

export async function executable(name) {
  check(typeof name === 'string' && name && !name.includes('\0'));
  const windows = process.platform === 'win32';
  const paths = path.isAbsolute(name)
    ? ['']
    : (process.env.PATH || '').split(path.delimiter).filter((p) => path.isAbsolute(p));
  check(path.isAbsolute(name) || path.basename(name) === name);
  if (windows && !name.toLowerCase().endsWith('.exe')) name += '.exe';
  for (const dir of paths) {
    try {
      const file = await fs.realpath(path.resolve(dir, name));
      await fs.access(file, constants.X_OK);
      if ((await fs.stat(file)).isFile() && (!windows || file.toLowerCase().endsWith('.exe'))) return file;
    } catch {}
  }
  throw Error('missing');
}

async function run(req, find, read, approve, output, signal) {
  const { command, env, cwd } = req;
  check(
    Array.isArray(command) &&
      command.length &&
      command.every((a) => typeof a === 'string' && !a.includes('\0')),
  );
  check(Array.isArray(env) && env.length && typeof cwd === 'string' && path.isAbsolute(cwd));
  const file = await executable(command[0]);
  const directory = await fs.realpath(cwd);
  const args = command.slice(1);
  const names = new Set();
  const bindings = env.map((item) => {
    const match = typeof item === 'string' && /^([a-zA-Z_][a-zA-Z_0-9]*)=(.+)$/u.exec(item);
    check(match && !names.has(match[1].toUpperCase()));
    names.add(match[1].toUpperCase());
    const { id, key, revision } = find(match[2]);
    return { name: match[1], id, key, revision };
  });
  await approve('Run ' + visible({ file, args, cwd: directory, bindings }));
  return launch({ file, args, cwd: directory, bindings }, read, output, signal);
}

async function launch({ file, args, cwd: directory, bindings }, read, output, signal) {
  const childEnv = Object.create(null);
  for (const key of [
    'PATH',
    'SystemRoot',
    'WINDIR',
    'HOME',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'TEMP',
    'TMP',
    'LANG',
  ]) {
    if (process.env[key]) childEnv[key] = process.env[key];
  }
  for (const binding of bindings) {
    const row = await read(binding.id);
    check(row.revision === binding.revision, 'conflict');
    check(!row.file && !row.value.includes('\0'));
    childEnv[binding.name] = row.value;
  }
  check(!signal.aborted, 'locked');
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd: directory,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
      signal,
    });
    child.on('error', reject);
    for (const stream of ['stdout', 'stderr']) {
      child[stream].on('data', (bytes) => output({ stream, bytes: bytes.toString('base64') }, child[stream]));
    }
    child.once('close', (code) => resolve({ ok: true, exit: code ?? 1 }));
  });
}

export async function operate(root, session, permissions, req, { approve, output, signal }) {
  const { op, target, input, dryRun } = req;
  const write = ['add', 'edit', 'delete'].includes(op);
  check(write || ['list', 'search', 'ref', 'get', 'run'].includes(op));
  if (write) check(permissions.write, 'denied');
  if (op === 'get') check(permissions.read, 'denied');
  const { state } = await inspectLibrary(root);
  check(state === 'ready' || (!write && state === 'folder-readonly'), 'readonly');
  const grants = permissions.grants;
  const rows = (await vault.list(root, session)).filter(row =>
    !grants || grants.some(g => g.bindings.some(b => b.id === row.id && b.revision === row.revision)));
  const find = (key) => {
    check(typeof key === 'string' && key.length);
    const matches = rows.filter((r) => r.id === key || r.key === key);
    check(matches.length, 'missing');
    check(matches.length === 1, 'conflict');
    return matches[0];
  };
  const read = (id) => vault.get(root, session, id);
  const confirm = async (label) => {
    check(!req.nonInteractive, 'denied');
    check(await approve(label, signal), 'denied');
    check(!signal.aborted, 'locked');
  };
  if (grants && op === 'run') {
    const grant = grants.find(g => g.id === target);
    check(grant && !req.command && !req.env && !req.cwd, 'denied');
    check(await executable(grant.file) === grant.file && await fs.realpath(grant.cwd) === grant.cwd, 'denied');
    return launch(grant, read, output, signal);
  }
  if (op === 'run') return run(req, find, read, confirm, output, signal);
  if (op === 'list' || op === 'search') {
    const query = op === 'search' ? fold(target) : '';
    return success(
      rows
        .filter(
          (r) =>
            (!req.category || fold(r.category) === fold(req.category)) &&
            (req.tag || []).every((tag) => r.tags.split(',').map(fold).includes(fold(tag))) &&
            [r.key, r.category, r.tags].some((s) => fold(s).includes(query)),
        )
        .map(meta),
      session,
    );
  }
  const row = op === 'add' ? null : find(target);
  if (op === 'ref') return success({ id: row.id, ref: meta(row).ref }, session);
  if (op === 'get') {
    const record = await read(row.id);
    check(!record.file);
    return success({ id: record.id, value: record.value }, session);
  }
  const remove = op === 'delete';
  let record;
  if (remove) {
    record = row;
    if (!dryRun) await confirm('Delete ' + visible({ id: row.id, key: row.key }));
  } else {
    check(input && typeof input === 'object' && !Array.isArray(input));
    const fields = row
      ? ['key', 'value', 'category', 'tags', 'revision']
      : ['key', 'value', 'category', 'tags'];
    check(Object.keys(input).every((k) => fields.includes(k)));
    if (row) {
      check(typeof input.revision === 'string' && Object.keys(input).length > 1);
      check(input.revision === row.revision, 'conflict');
      const old = await read(row.id);
      check(!old.file);
      record = { ...old, ...input };
    } else {
      record = { id: randomUUID(), category: '', tags: '', ...input };
    }
    const { revision, ...data } = record;
    vault.validateRecord(data);
  }
  check(!signal.aborted, 'locked');
  if (!dryRun) await vault.save(root, session, record, remove);
  return success({ operation: op, id: dryRun && !row ? null : record.id, dryRun: !!dryRun }, session);
}
