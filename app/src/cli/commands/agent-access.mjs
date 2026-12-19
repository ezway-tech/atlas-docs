import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { libraryIdentityKey, resolveRegistryDir } from '../../library/user-registry.mjs';
import { pathIsWithinRoot } from '../../library/paths.mjs';
import { list } from '../../library/vault.mjs';
import { check, executable } from './secret-agent.mjs';
import { startSession } from './secret-session.mjs';

const active = new Map();
const digest = raw => createHash('sha256').update(raw).digest('hex');
const maxBytes = 16384;
async function directory(root) {
  const dir = path.join(resolveRegistryDir(), 'agent-requests', libraryIdentityKey(root));
  check(!pathIsWithinRoot(dir, root), 'denied');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  check(!pathIsWithinRoot(await fs.realpath(dir), root), 'denied');
  return dir;
}

function validate({ file, args, cwd, names }) {
  check(path.isAbsolute(file) && path.isAbsolute(cwd) && Array.isArray(args));
  check(Array.isArray(names) && names.length > 0 && names.length <= 16);
  check(names.every(n => typeof n === 'string' && /^[A-Za-z_]\w*$/.test(n)));
  check(new Set(names.map(n => n.toUpperCase())).size === names.length);
  check([file, cwd, ...args].every(s => typeof s === 'string' && !/[\p{Cc}\p{Cf}]/u.test(s)));
}

// Only the local CLI proposes commands. The browser can select a digest and
// vault entries, never supply an executable, arguments or a working directory.
export async function submitRequest(root, names, [program, ...args]) {
  const request = { file: await executable(program), args, cwd: await fs.realpath(process.cwd()), names };
  validate(request);
  const raw = JSON.stringify(request);
  check(Buffer.byteLength(raw) <= maxBytes);
  const id = digest(raw);
  const file = path.join(await directory(root), id);
  await fs.writeFile(file, raw, { flag: 'wx', mode: 0o600 }).catch(async e => {
    if (e.code !== 'EEXIST') throw e;
    check((await fs.lstat(file)).isFile() && await fs.readFile(file, 'utf8') === raw, 'conflict');
    await fs.utimes(file, new Date(), new Date());
  });
  return { id, review: 'Secret Manager > Agent Access', run: 'atlas-docs secret run ' + id };
}

async function pending(root) {
  const dir = await directory(root);
  const requests = [];
  for (const id of await fs.readdir(dir)) {
    if (!/^[a-f0-9]{64}$/.test(id)) continue;
    const filePath = path.join(dir, id);
    try {
      const stat = await fs.lstat(filePath);
      if (!stat.isFile() || stat.size > maxBytes) continue;
      if (Date.now() - stat.mtimeMs > 900000) {
        await fs.unlink(filePath);
        continue;
      }
      const raw = await fs.readFile(filePath, 'utf8');
      check(digest(raw) === id);
      const { file, args, cwd, names } = JSON.parse(raw);
      validate({ file, args, cwd, names });
      requests.push({ id, file, args, cwd, names });
    } catch { /* Ignore incomplete or concurrently removed requests. */ }
  }
  return requests;
}

export async function agentState(root) {
  const server = active.get(root);
  return { active: server?.status() ?? null, pending: await pending(root) };
}

export async function stopAgent(root) {
  await active.get(root)?.close();
}

export async function grantAgent(root, session, selections, hours, valid) {
  check([1, 4, 0].includes(hours) && Array.isArray(selections) && selections.length);
  const requests = await pending(root);
  const rows = await list(root, session);
  const grants = selections.map(({ id, entries }) => {
    const request = requests.find(r => r.id === id);
    check(request && Array.isArray(entries) && entries.length === request.names.length, 'conflict');
    const bindings = request.names.map((name, i) => {
      const row = rows.find(r => r.id === entries[i].id && r.revision === entries[i].revision);
      check(row && !row.isFile, 'conflict');
      return { name, id: row.id, key: row.key, revision: row.revision };
    });
    return { ...request, bindings };
  });
  check(valid(), 'locked');
  const server = await startSession(root, { ...session, key: Buffer.from(session.key) },
    { read: false, write: false, grants }, () => false, hours ? hours * 3600000 : Infinity);
  if (!valid()) {
    await server.close();
    throw Error('locked');
  }
  active.set(root, server);
  server.done.then(() => {
    if (active.get(root) === server) active.delete(root);
  });
  const dir = await directory(root);
  await Promise.all(grants.map(g => fs.unlink(path.join(dir, g.id)).catch(() => {})));
  return server.status();
}
