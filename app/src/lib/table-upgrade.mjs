import path from 'node:path';
import {
  readFile,
  writeFile,
  mkdir,
  lstat,
  realpath,
  rename,
  unlink,
  statfs,
  access,
  constants,
} from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { projectIgnore } from '../library/project-ignore.mjs';
import { upgradeMarkdown } from './smart-codec.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const read = async (file) =>
  readFile(file)
    .then(JSON.parse)
    .catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
async function publish(file, value) {
  const tmp = file + '.' + randomUUID();
  await writeFile(tmp, JSON.stringify(value, null, 2), { flag: 'wx', mode: 0o600, flush: true });
  await rename(tmp, file);
}
async function checked(root, relative) {
  const file = path.join(root, relative);
  if (!/\.(?:md|markdown)$/i.test(relative)) throw Error('Invalid document');
  if (!file.startsWith(root + path.sep) || (await realpath(file)) !== file || !(await lstat(file)).isFile())
    throw Error('Unsafe document path');
  return file;
}
async function swap(file, bytes, expected) {
  const temp = path.join(path.dirname(file), '.atlas-table-' + randomUUID());
  try {
    await writeFile(temp, bytes, { mode: (await lstat(file)).mode, flag: 'wx', flush: true });
    if (hash(await readFile(temp)) !== hash(bytes) || hash(await readFile(file)) !== expected)
      throw Error('Concurrent edit: ' + file);
    await rename(temp, file);
    if (hash(await readFile(file)) !== hash(bytes)) throw Error('Write verification failed: ' + file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}
async function rollback(root, journal) {
  const patches = [];
  for (const f of journal.files) {
    const target = await checked(root, f.name);
    const current = hash(await readFile(target));
    if (current === f.before) continue;
    if (current !== f.after) throw Error('External edit preserved: ' + f.name);
    const bytes = await readFile(await checked(journal.backup, f.name));
    if (hash(bytes) !== f.before) throw Error('Backup mismatch: ' + f.name);
    patches.push({ target, bytes, current });
  }
  for (const p of patches) await swap(p.target, p.bytes, p.current);
}

export async function upgradeProject(core, root, options = {}) {
  const env = options.env || process.env;
  const registry = core.resolveRegistryDir(env);
  const dir = path.join(registry, 'table-upgrades', core.libraryIdentityKey(root));
  const state = path.join(dir, 'state.json');
  if (core.pathIsWithinRoot(dir, root)) throw Error('Registry inside project');
  await mkdir(dir, { recursive: true });
  const previous = await read(state);
  if (previous?.status === 'writing' || options.restore) {
    if (!previous?.backup || previous.root !== root) throw Error('No backup for this project');
    await rollback(root, previous);
    await publish(state, { ...previous, status: 'restored' });
    return { status: 'restored', backup: previous.backup };
  }
  if (previous?.status === 'restored' && !options.retry)
    return { status: 'restored', backup: previous.backup };
  const info = await core.inspectLibrary(root);
  if (info.state !== 'ready') return { status: info.state };
  const folder = info.db?.layout === core.folderLayout;
  const base = folder ? root : path.join(root, 'docs');
  if (
    !folder &&
    !(await lstat(base).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    }))
  )
    return { status: 'empty' };
  if ((await realpath(base)) !== base) throw Error('Unsafe documents directory');
  const rules = await projectIgnore(root);
  const { files, unreadable } = await core.listFolderFiles(
    base,
    folder
      ? rules
      : {
          matches: (name, isDirectory) => rules.matches('docs/' + name, isDirectory),
        },
  );
  if (unreadable.length) throw Error('Unreadable folders');
  const plan = [];
  for (const item of files) {
    if (!/\.(md|markdown)$/i.test(item.path)) continue;
    const name = folder ? item.path : 'docs/' + item.path;
    const file = await checked(root, name);
    const bytes = await readFile(file);
    const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const next = upgradeMarkdown(raw);
    if (!next.count) continue;
    if (folder ? Buffer.byteLength(next.raw) > 16 * 1024 * 1024 : next.raw.length > 1500000)
      throw Error('Document exceeds size limit: ' + name);
    await access(file, constants.W_OK);
    plan.push({ name, file, before: hash(bytes), after: hash(next.raw), raw: next.raw, count: next.count });
  }
  if (!plan.length) return { status: 'current', backup: previous?.backup };
  const parent = path.resolve(env.ATLAS_DOCS_UPGRADE_BACKUP_DIR || path.join(dir, 'backups'));
  if (core.pathIsWithinRoot(parent, root)) throw Error('Backup inside project');
  await mkdir(parent, { recursive: true });
  const disk = await statfs(parent);
  if (disk.bavail * disk.bsize < plan.reduce((n, f) => n + Buffer.byteLength(f.raw) * 2, 0))
    throw Error('Insufficient storage');
  let backup;
  if (folder) {
    backup = path.join(parent, 'smart-' + randomUUID());
    for (const f of [...plan, { name: 'db.json', file: path.join(root, 'db.json') }]) {
      const dest = path.join(backup, f.name);
      await mkdir(path.dirname(dest), { recursive: true });
      const bytes = await readFile(f.file);
      await writeFile(dest, bytes, { flag: 'wx', flush: true });
      if (hash(await readFile(dest)) !== hash(bytes)) throw Error('Backup verification failed');
    }
  } else {
    backup = (await core.createFullBackup(root, parent)).backupDir;
    await core.verifyFullBackup(backup);
  }
  for (const f of plan)
    if (hash(await readFile(path.join(backup, f.name))) !== f.before)
      throw Error('Source changed while backing up');
  const journal = {
    root,
    backup,
    status: 'writing',
    files: plan.map(({ name, before, after, count }) => ({ name, before, after, count })),
  };
  await publish(state, journal);
  try {
    for (const f of plan) {
      await swap(await checked(root, f.name), f.raw, f.before);
      await options.afterWrite?.(f.name);
    }
    for (const f of plan) if (hash(await readFile(f.file)) !== f.after) throw Error('Integrity check failed');
    await publish(state, { ...journal, status: 'complete' });
  } catch (e) {
    await rollback(root, journal);
    await publish(state, { ...journal, status: 'restored', error: e.message });
    throw e;
  }
  return { status: 'complete', count: plan.reduce((n, f) => n + f.count, 0), backup };
}
export async function upgradeRegistered(core, options = {}) {
  const env = options.env || process.env,
    results = [];
  const entries = (await core.loadUserRegistry(env)).libraries;
  for (const { path: root } of entries) {
    let lock;
    try {
      await core.assertWithinAllowedRoots(root, core.resolveAllowedRoots(env), { mustExist: true });
      if ((await realpath(root)) !== root) throw Error('Noncanonical project');
      const info = await core.inspectLibrary(root);
      if (
        info.state === 'ready' &&
        !info.db?.layout &&
        !(await lstat(path.join(root, 'docs')).catch((e) => {
          if (e.code !== 'ENOENT') throw e;
        }))
      ) {
        results.push({ root, status: 'empty' });
        continue;
      }
      if (info.state !== 'ready') {
        results.push({ root, status: info.state });
        continue;
      }
      if (root === options.skipRoot) {
        results.push({ root, status: 'readOnly' });
        continue;
      }
      if (root !== options.heldRoot) lock = await core.acquireLibraryLock(root, 'table-upgrade');
      results.push({ root, ...(await upgradeProject(core, root, { env })) });
    } catch (e) {
      results.push({ root, status: e.code || 'error', message: e.message });
    } finally {
      await lock?.release();
    }
  }
  const dir = path.join(core.resolveRegistryDir(env), 'table-upgrades');
  await mkdir(dir, { recursive: true });
  await publish(path.join(dir, 'report.json'), results);
  return results;
}
