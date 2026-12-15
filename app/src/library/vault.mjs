import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv, createHash, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const digest = (data) => createHash('sha256').update(data).digest('hex');
const derive = promisify(scrypt);
const base = (root) => path.join(root, '.atlas-vault');
const suffix = '.secret.json';
const header = 'vault.json';
const sizeLimit = 2 * 1024 * 1024;
const fail = (code) => {
  throw new Error(code);
};
const check = (condition) => {
  if (!condition) fail('invalid');
};
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
const short = (value) => typeof value === 'string' && value.length <= 256;
const types = ['text', 'password', 'number', 'url', 'email', 'date', 'multiline'];
function segments(folder) {
  check(typeof folder === 'string' && folder.length < 500);
  const parts = folder ? folder.split('/') : [];
  for (const p of parts)
    check(
      p.length <= 100 &&
        !/^[. ]|[. ]$|[<>:"\\|?*\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p) &&
        p.length,
    );
  return parts;
}
export function validateRecord(r) {
  check(
    validId(r.id) &&
      short(r.name) &&
      r.name.trim() &&
      short(r.tags) &&
      typeof r.notes === 'string' &&
      typeof r.template === 'boolean' &&
      Array.isArray(r.fields) &&
      r.fields.length <= 200,
  );
  segments(r.folder);
  const keys = new Set();
  for (const f of r.fields) {
    check(
      validId(f.key) &&
        !keys.has(f.key) &&
        short(f.label) &&
        f.label.trim() &&
        types.includes(f.type) &&
        typeof f.value === 'string' &&
        (!r.template || !f.value),
    );
    keys.add(f.key);
  }
  check(Buffer.byteLength(JSON.stringify(r)) < 1024 * 1024);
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
async function wrap(password, key) {
  check(typeof password === 'string' && password.length >= 12 && password.length <= 1024);
  const salt = randomBytes(16);
  const kek = await kdf(password, salt);
  try {
    return JSON.stringify({
      version: 1,
      salt: salt.toString('base64'),
      wrapped: seal(kek, key.toString('base64'), 'key'),
    });
  } finally {
    kek.fill(0);
  }
}
async function kdf(password, salt) {
  check(salt.length === 16 && typeof password === 'string' && password.length <= 1024);
  return derive(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}
async function unwrap(raw, password) {
  const h = JSON.parse(raw);
  check(h.version === 1);
  const kek = await kdf(password, Buffer.from(h.salt, 'base64'));
  try {
    const key = Buffer.from(open(kek, h.wrapped, 'key'), 'base64');
    check(key.length === 32);
    return { key, version: digest(raw) };
  } finally {
    kek.fill(0);
  }
}
async function regular(file) {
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
export async function unlock(root, password) {
  return unwrap(await current(root), password);
}
async function publish(root, raw, rows) {
  return exclusive(root, async () => {
    if (await exists(root)) fail('conflict');
    const tmp = await fs.mkdtemp(path.join(root, '.atlas-vault-'));
    try {
      await fs.writeFile(path.join(tmp, header), raw, { mode: 0o600 });
      for (const { record, bytes } of rows) {
        const dir = path.join(tmp, ...segments(record.folder));
        await fs.mkdir(dir, { recursive: true, mode: 0o700 });
        await fs.writeFile(path.join(dir, record.id + suffix), bytes, { flag: 'wx', mode: 0o600 });
      }
      await fs.rename(tmp, base(root));
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
}
export async function initialize(root, password) {
  const key = randomBytes(32);
  const raw = await wrap(password, key);
  await publish(root, raw, []);
  return { key, version: digest(raw) };
}
export async function changePassword(root, session, oldPassword, password) {
  const verified = await unlock(root, oldPassword);
  try {
    if (!session.key.equals(verified.key) || verified.version !== session.version) fail('locked');
    const raw = await wrap(password, session.key);
    await exclusive(root, async () => {
      await current(root, session);
      await atomic(path.join(base(root), header), raw);
    });
  } finally {
    verified.key.fill(0);
  }
}
function decode(key, bytes, folder) {
  const envelope = JSON.parse(bytes);
  check(envelope.version === 1);
  const record = open(key, envelope.data, 'record');
  record.folder = folder;
  validateRecord(record);
  return record;
}
async function scan(root, session) {
  await current(root, session);
  const rows = new Map();
  async function walk(dir, folder) {
    await directory(dir);
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      check(!entry.isSymbolicLink());
      if (entry.isDirectory()) {
        const next = folder ? folder + '/' + entry.name : entry.name;
        segments(next);
        await walk(file, next);
      } else if (entry.name.endsWith(suffix)) {
        const bytes = await regular(file);
        const record = decode(session.key, bytes, folder);
        if (rows.has(record.id)) fail('conflict');
        rows.set(record.id, {
          file,
          record,
          bytes,
          revision: digest(folder + '\0' + entry.name + '\0' + bytes),
        });
      }
    }
  }
  await walk(base(root), '');
  return rows;
}
export async function list(root, session) {
  const rows = await scan(root, session);
  return Array.from(rows.values(), ({ record: r, revision }) => ({
    id: r.id,
    name: r.name,
    folder: r.folder,
    tags: r.tags,
    template: r.template,
    revision,
    fields: r.fields.map(({ key, label, type }) => ({ key, label, type })),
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
      return;
    }
    let dir = base(root);
    for (const part of segments(record.folder)) {
      dir = path.join(dir, part);
      try {
        await fs.mkdir(dir, { mode: 0o700 });
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      await directory(dir);
    }
    const file = row?.file ?? path.join(dir, record.id + suffix);
    if (!row) {
      try {
        await fs.lstat(file);
        fail('conflict');
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    const bytes = JSON.stringify({ version: 1, data: seal(session.key, record, 'record') });
    if (row && record.folder !== row.record.folder) {
      const target = path.join(dir, path.basename(file));
      try {
        await fs.lstat(target);
        fail('conflict');
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
      await fs.rename(file, target);
      try {
        await atomic(target, bytes);
      } catch (e) {
        await fs.rename(target, file);
        throw e;
      }
    } else await atomic(file, bytes);
    return record.id;
  });
}
export async function backup(root, session) {
  return exclusive(root, async () => {
    const config = await current(root, session);
    const rows = Array.from((await scan(root, session)).values(), ({ record, bytes }) => [
      record.folder,
      bytes,
    ]);
    return { config, archive: seal(session.key, rows, 'backup') };
  });
}
export async function restore(root, password, { config, archive }) {
  check(typeof config === 'string' && config.length < 4096);
  const session = await unwrap(config, password);
  try {
    const ids = new Set();
    const rows = open(session.key, archive, 'backup').map(([folder, bytes]) => {
      const record = decode(session.key, bytes, folder);
      check(!ids.has(record.id));
      ids.add(record.id);
      return { record, bytes };
    });
    await publish(root, config, rows);
    return session;
  } catch (e) {
    session.key.fill(0);
    throw e;
  }
}
