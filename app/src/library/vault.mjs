import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv, createHash, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { resolveRegistryDir, libraryIdentityKey } from './user-registry.mjs';
import { pathIsWithinRoot } from './paths.mjs';

import { maxVaultFileBytes } from './vault-file.mjs';

const digest = (data) => createHash('sha256').update(data).digest('hex');
const derive = promisify(scrypt);
const base = (root) => path.join(root, '.atlas-vault');
const suffix = '.secret.json';
const header = 'vault.json';
// File bytes are base64 inside the record, then the encrypted envelope is base64 again.
const recordLimit = Math.ceil(maxVaultFileBytes * 16 / 9) + 32 * 1024;
const fail = (code) => {
  throw new Error(code);
};
const check = (condition) => {
  if (!condition) fail('invalid');
};
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
const short = (value) => typeof value === 'string' && value.length <= 256;
export function validateRecord(r) {
  check(
    r &&
      validId(r.id) &&
      short(r.key) &&
      r.key.trim() &&
      typeof r.value === 'string' &&
      short(r.category) &&
      short(r.tags) &&
      Object.keys(r).every((k) => ['id', 'key', 'value', 'category', 'tags', 'file'].includes(k)),
  );
  if (!Object.hasOwn(r, 'file')) {
    check(Buffer.byteLength(JSON.stringify(r)) < 1024 * 1024);
    return;
  }
  const file = r.file;
  check(file && short(file.name) && file.name.trim() && !/[/\\\x00-\x1f\x7f]/.test(file.name) &&
    file.name !== '.' && file.name !== '..' && short(file.type) && /^[\x20-\x7e]*$/.test(file.type) &&
    Object.keys(file).every((key) => ['name', 'type', 'size'].includes(key)) &&
    Number.isInteger(file.size) && file.size >= 0 && file.size <= maxVaultFileBytes &&
    r.value.length === 4 * Math.ceil(file.size / 3));
  const bytes = Buffer.from(r.value, 'base64');
  check(bytes.length === file.size && bytes.toString('base64') === r.value);
}
function seal(key, data, context) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('atlas-vault-v1/' + context));
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(data)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64');
}
function open(key, bytes, context) {
  try {
    const b = Buffer.from(bytes, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    cipher.setAAD(Buffer.from('atlas-vault-v1/' + context));
    cipher.setAuthTag(b.subarray(-16));
    return JSON.parse(Buffer.concat([cipher.update(b.subarray(12, -16)), cipher.final()]).toString());
  } catch {
    fail('auth');
  }
}
async function wrap(password, key, context = 'key') {
  check(typeof password === 'string' && password.length >= 12 && password.length <= 1024);
  const salt = randomBytes(16);
  const kek = await kdf(password, salt);
  try {
    return JSON.stringify({
      version: 1,
      salt: salt.toString('base64'),
      wrapped: seal(kek, key.toString('base64'), context),
    });
  } finally {
    kek.fill(0);
  }
}
async function kdf(password, salt) {
  check(salt.length === 16 && typeof password === 'string' && password.length <= 1024);
  return derive(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}
async function unwrap(raw, password, context = 'key') {
  const h = JSON.parse(raw);
  check(h.version === 1);
  const kek = await kdf(password, Buffer.from(h.salt, 'base64'));
  try {
    const key = Buffer.from(open(kek, h.wrapped, context), 'base64');
    check(key.length === 32);
    return { key, version: digest(raw), backupFailed: false };
  } finally {
    kek.fill(0);
  }
}
async function regular(file, sizeLimit = 2 * 1024 * 1024) {
  const st = await fs.lstat(file);
  check(st.isFile() && st.nlink === 1 && st.size <= sizeLimit);
  return fs.readFile(file, 'utf8');
}
async function directory(dir) {
  const st = await fs.lstat(dir);
  check(st.isDirectory() && !st.isSymbolicLink());
}
export async function exists(root) {
  try {
    await directory(base(root));
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}
async function atomic(file, raw) {
  const tmp = path.join(path.dirname(file), '.' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(tmp, raw, { flag: 'wx', mode: 0o600 });
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
// Serialize CLI and HTTP writers. Never steal a lock from a live writer.
async function exclusive(root, run) {
  const lock = path.join(root, '.atlas-vault.lock');
  try {
    await fs.mkdir(lock, { mode: 0o700 });
  } catch (e) {
    if (e.code === 'EEXIST') fail('conflict');
    throw e;
  }
  try {
    return await run();
  } finally {
    await fs.rmdir(lock);
  }
}
async function current(root, session) {
  await directory(base(root));
  const raw = await regular(path.join(base(root), header));
  if (session && session.version !== digest(raw)) fail('locked');
  return raw;
}
export async function verifySession(root, session) {
  await current(root, session);
}
export async function unlock(root, password, protect = false) {
  const session = await unwrap(await current(root), password);
  if (protect) {
    try {
      await exclusive(root, () => snapshot(root, session));
    } catch {
      session.backupFailed = true;
    }
  }
  return session;
}
async function publish(root, raw, rows, session) {
  return exclusive(root, async () => {
    if (await exists(root)) fail('conflict');
    const tmp = await fs.mkdtemp(path.join(root, '.atlas-vault-'));
    try {
      await fs.writeFile(path.join(tmp, header), raw, { mode: 0o600 });
      for (const { record, bytes } of rows) {
        await fs.writeFile(path.join(tmp, record.id + suffix), bytes, { flag: 'wx', mode: 0o600 });
      }
      await fs.rename(tmp, base(root));
      await snapshot(root, session);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
}
export async function initialize(root, password) {
  const key = randomBytes(32);
  const raw = await wrap(password, key);
  const session = { key, version: digest(raw), backupFailed: false };
  await publish(root, raw, [], session);
  return session;
}
async function replaceHeader(root, verified, raw) {
  await exclusive(root, async () => {
    await current(root, verified);
    await atomic(path.join(base(root), header), raw);
    verified.version = digest(raw);
    await snapshot(root, verified);
  });
}

export async function changePassword(root, session, oldPassword, password) {
  const verified = await unlock(root, oldPassword);
  try {
    if (!session.key.equals(verified.key) || verified.version !== session.version) fail('locked');
    await replaceHeader(root, verified, await wrap(password, verified.key));
    Object.assign(session, backupStatus(verified));
  } finally {
    verified.key.fill(0);
  }
}

export async function createRecoveryCode(root, session, password) {
  const raw = await current(root, session);
  const verified = await unwrap(raw, password);
  try {
    if (!session.key.equals(verified.key)) fail('locked');
    const code = randomBytes(32).toString('base64url');
    const recovery = await wrap(code, verified.key, 'recovery');
    await replaceHeader(root, verified, JSON.stringify({ ...JSON.parse(raw), recovery }));
    return { code, ...backupStatus(verified) };
  } finally {
    verified.key.fill(0);
  }
}

export async function recoverPassword(root, code, password) {
  const raw = await current(root);
  const { recovery } = JSON.parse(raw);
  if (typeof recovery !== 'string' || typeof code !== 'string' || !/^[\w-]{43}$/.test(code)) fail('auth');
  const verified = await unwrap(recovery, code, 'recovery');
  try {
    // Check the full header under the writer lock so only one reset can consume this code.
    verified.version = digest(raw);
    await replaceHeader(root, verified, await wrap(password, verified.key));
    return backupStatus(verified);
  } finally {
    verified.key.fill(0);
  }
}
function decode(key, bytes) {
  check(typeof bytes === 'string' && Buffer.byteLength(bytes) <= recordLimit);
  const envelope = JSON.parse(bytes);
  check(envelope.version === 1);
  const record = open(key, envelope.data, 'record');
  validateRecord(record);
  return record;
}
async function scan(root, session) {
  await current(root, session);
  const rows = new Map();
  const dir = base(root);
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    check(!entry.isSymbolicLink() && !entry.isDirectory());
    if (!entry.name.endsWith(suffix)) continue;
    const file = path.join(dir, entry.name);
    const bytes = await regular(file, recordLimit);
    const record = decode(session.key, bytes);
    if (rows.has(record.id)) fail('conflict');
    rows.set(record.id, { file, record, bytes, revision: digest(entry.name + '\0' + bytes) });
  }
  return rows;
}
export async function list(root, session) {
  const rows = await scan(root, session);
  return Array.from(rows.values(), ({ record: { id, key, category, tags }, revision }) => ({
    id,
    key,
    category,
    tags,
    revision,
  }));
}
export async function get(root, session, id) {
  const row = (await scan(root, session)).get(id);
  if (!row) fail('missing');
  return { ...row.record, revision: row.revision };
}
export async function save(root, session, input, remove = false) {
  const { revision, ...record } = input;
  check(validId(record.id));
  if (!remove) validateRecord(record);
  return exclusive(root, async () => {
    const row = (await scan(root, session)).get(record.id);
    if (row ? row.revision !== revision : !!revision || remove) fail('conflict');
    if (remove) {
      await fs.unlink(row.file);
      await snapshot(root, session);
      return;
    }
    const file = row?.file ?? path.join(base(root), record.id + suffix);
    if (!row) {
      try {
        await fs.lstat(file);
        fail('conflict');
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    const bytes = JSON.stringify({ version: 1, data: seal(session.key, record, 'record') });
    await atomic(file, bytes);
    await snapshot(root, session);
    return record.id;
  });
}
async function contents(root, session) {
  const config = await current(root, session);
  const rows = Array.from((await scan(root, session)).values(), ({ bytes }) => bytes).sort();
  return { config, rows };
}
function pack(session, { config, rows }) {
  return { config, archive: seal(session.key, rows, 'backup') };
}
export async function backup(root, session) {
  return exclusive(root, async () => pack(session, await contents(root, session)));
}

export function backupStatus(session) {
  return { backupFailed: session.backupFailed, backupAccessDenied: session.backupAccessDenied };
}

// Called under the project lock. A failed copy must not turn a committed edit into a retry.
async function snapshot(root, session) {
  try {
    const project = await fs.realpath(root);
    const parent = path.resolve(process.env.ATLAS_DOCS_VAULT_BACKUP_DIR?.trim() ||
      path.join(resolveRegistryDir(), 'vault-backups'));
    check(!pathIsWithinRoot(parent, project));
    await fs.mkdir(parent, { recursive: true, mode: 0o700 });
    check(!pathIsWithinRoot(parent, project));
    const label = path.basename(project).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
    const dir = path.join(parent, label + '-' + libraryIdentityKey(project));
    check(!pathIsWithinRoot(dir, project));
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await directory(dir);
    const data = await contents(root, session);
    const hash = digest(JSON.stringify(data));
    const files = (await fs.readdir(dir))
      .filter((name) => /^atlas-vault-\d{13}-[a-f0-9]{64}\.backup\.json$/.test(name)).sort().reverse();
    const last = files[0];
    if (!last?.endsWith('-' + hash + '.backup.json') ||
        !(await matchesSnapshot(path.join(dir, last), session, hash))) {
      const stamp = Math.max(Date.now(), last ? Number(last.split('-')[2]) + 1 : 0);
      const name = 'atlas-vault-' + stamp + '-' + hash + '.backup.json';
      await atomic(path.join(dir, name), JSON.stringify(pack(session, data)));
      files.unshift(name);
    }
    for (const old of files.slice(10)) await fs.unlink(path.join(dir, old));
    session.backupFailed = false;
    session.backupAccessDenied = false;
  } catch (error) {
    session.backupAccessDenied = ['EACCES', 'EPERM', 'EROFS'].includes(error.code);
    session.backupFailed = true;
  }
}
async function matchesSnapshot(file, session, hash) {
  try {
    if (!(await fs.lstat(file)).isFile()) return false;
    const { config, archive } = JSON.parse(await fs.readFile(file, 'utf8'));
    const rows = open(session.key, archive, 'backup');
    return digest(JSON.stringify({ config, rows })) === hash;
  } catch {
    return false;
  }
}
export async function restore(root, password, { config, archive }) {
  check(typeof config === 'string' && config.length < 4096);
  const session = await unwrap(config, password);
  try {
    const ids = new Set();
    const rows = open(session.key, archive, 'backup').map((bytes) => {
      const record = decode(session.key, bytes);
      check(!ids.has(record.id));
      ids.add(record.id);
      return { record, bytes };
    });
    await publish(root, config, rows, session);
    return session;
  } catch (e) {
    session.key.fill(0);
    throw e;
  }
}

// Each token wraps a project-specific key. Keep its envelope outside the
// library and its backups. No bearer credential is stored on disk.
async function tokenDirectory(root) {
  const dir = path.join(resolveRegistryDir(), 'access-tokens', libraryIdentityKey(root));
  check(!pathIsWithinRoot(dir, root));
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await directory(dir);
  check(!pathIsWithinRoot(await fs.realpath(dir), root));
  return dir;
}

export function parseAccessToken(value) {
  const match = /^atlas_v1_([1-9]\d{0,4})_([0-9a-f]{24})_([0-9a-f]{64})$/.exec(value);
  if (!match || Number(match[1]) > 65535) fail('auth');
  return { port: Number(match[1]), project: match[2], id: digest(value), key: Buffer.from(match[3], 'hex') };
}

export async function issueAccessToken(root, session, port, { name, minutes, scope }) {
  check(typeof name === 'string' && name.trim() && name.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(name));
  check(Number.isSafeInteger(minutes) && minutes > 0 && Number.isSafeInteger(Date.now() + minutes * 60000));
  check(['read', 'full'].includes(scope));
  await current(root, session);
  const value = 'atlas_v1_' + port + '_' + libraryIdentityKey(root) + '_' + randomBytes(32).toString('hex');
  const { id, key } = parseAccessToken(value);
  try {
    const meta = { id, name: name.trim(), scope, expiresAt: new Date(Date.now() + minutes * 60000).toISOString() };
    const version = session.version;
    const wrapped = seal(key, session.key.toString('base64'), 'access/' + version + JSON.stringify(meta));
    await atomic(path.join(await tokenDirectory(root), id), JSON.stringify({ meta, version, wrapped }));
    return { value, meta };
  } finally {
    key.fill(0);
  }
}

export async function listAccessTokens(root, session) {
  await current(root, session);
  const dir = await tokenDirectory(root);
  const rows = [];
  for (const id of await fs.readdir(dir)) {
    if (!/^[a-f0-9]{64}$/.test(id)) continue;
    try {
      const { meta, version } = JSON.parse(await regular(path.join(dir, id), 4096));
      if (meta.id === id && version === session.version && Date.parse(meta.expiresAt) > Date.now())
        rows.push(meta);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return rows.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}

export async function revokeAccessToken(root, session, id) {
  check(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id));
  await current(root, session);
  await fs.rm(path.join(await tokenDirectory(root), id), { force: true });
}

export async function authenticateAccessToken(root, value) {
  const { project, id, key } = parseAccessToken(value);
  try {
    check(project === libraryIdentityKey(root));
    const { meta, version, wrapped } = JSON.parse(await regular(path.join(await tokenDirectory(root), id), 4096));
    check(meta.id === id && Date.parse(meta.expiresAt) > Date.now());
    await current(root, { version });
    const raw = open(key, wrapped, 'access/' + version + JSON.stringify(meta));
    return { key: Buffer.from(raw, 'base64'), version, meta };
  } catch {
    fail('auth');
  } finally {
    key.fill(0);
  }
}
