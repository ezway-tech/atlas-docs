import net from 'node:net';
import { once } from 'node:events';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { libraryIdentityKey, resolveRegistryDir } from '../../library/user-registry.mjs';
import { pathIsWithinRoot } from '../../library/paths.mjs';
import { verifySession } from '../../library/vault.mjs';
import { operate, check, failure, success } from './secret-agent.mjs';

const windows = process.platform === 'win32';
const tokenPath = (root) =>
  path.join(resolveRegistryDir(), 'secret-sessions', libraryIdentityKey(root) + '.json');
function address(key) {
  const id = createHash('sha256').update(key).digest('hex').slice(0, 40);
  return windows ? '\\\\.\\pipe\\atlas-secret-' + id : '/tmp/atlas-secret-' + id + '.sock';
}
async function load(root) {
  try {
    const file = tokenPath(root);
    const stat = await fs.lstat(file);
    check(
      stat.isFile() &&
        stat.size < 512 &&
        (windows || (stat.uid === process.getuid() && !(stat.mode & 0o077))),
    );
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    check(Number.isSafeInteger(data.pid) && data.pid > 0 && /^[0-9a-f]{64}$/.test(data.token));
    return { pid: data.pid, key: Buffer.from(data.token, 'hex') };
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
async function publish(root, key) {
  const file = tokenPath(root);
  const dir = path.dirname(file);
  check(!pathIsWithinRoot(dir, root), 'denied');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  check(!pathIsWithinRoot(await fs.realpath(dir), root), 'denied');
  const info = await fs.lstat(dir);
  check(info.isDirectory() && (windows || (info.uid === process.getuid() && !(info.mode & 0o077))));
  if (windows) {
    const bin = path.join(process.env.SystemRoot, 'System32');
    const options = { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] };
    const sid = execFileSync(path.join(bin, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], options).match(
      /S-1-[0-9-]+/,
    )?.[0];
    check(sid);
    execFileSync(
      path.join(bin, 'icacls.exe'),
      [dir, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F'],
      options,
    );
  }
  const old = await load(root);
  if (old) {
    try {
      process.kill(old.pid, 0);
      throw Error('conflict');
    } catch (e) {
      if (e.code !== 'ESRCH') throw Error('conflict');
    }
    await fs.unlink(file);
  }
  const temp = file + '.' + randomBytes(12).toString('hex');
  try {
    await fs.writeFile(temp, JSON.stringify({ pid: process.pid, token: key.toString('hex') }), {
      flag: 'wx',
      mode: 0o600,
    });
    await fs.link(temp, file);
  } catch (e) {
    if (e.code === 'EEXIST') throw Error('conflict');
    throw e;
  } finally {
    await fs.rm(temp, { force: true });
  }
}

// Bind the request and ordered responses to a fresh server challenge per connection.
// The token itself never crosses the pipe, even if another process impersonates it.
function seal(key, context, data) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64') + '\n';
}
function open(key, context, line) {
  const buf = Buffer.from(line, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString());
}
async function* frames(socket, limit) {
  socket.setEncoding('ascii');
  let pending = '';
  for await (const chunk of socket) {
    pending += chunk;
    let i;
    while ((i = pending.indexOf('\n')) >= 0) {
      check(i <= limit);
      yield pending.slice(0, i);
      pending = pending.slice(i + 1);
    }
    check(pending.length <= limit);
  }
}

export async function requestSession(root, req) {
  const stored = await load(root);
  if (!stored) return null;
  const { key } = stored;
  const socket = net.createConnection(address(key));
  socket.setTimeout(5000, () => socket.destroy());
  let challenge,
    seq = 0;
  try {
    for await (const line of frames(socket, 64 * 1024 * 1024)) {
      if (!challenge) {
        check(/^[0-9a-f]{64}$/.test(line));
        challenge = line;
        socket.write(seal(key, challenge, { ...req, project: libraryIdentityKey(root) }));
        socket.setTimeout(0);
        continue;
      }
      const response = open(key, challenge + ':' + seq++, line);
      if (!response.stream) return response;
      check(req.op === 'run' && ['stdout', 'stderr'].includes(response.stream));
      const out = process[response.stream];
      if (!out.write(Buffer.from(response.bytes, 'base64'))) await once(out, 'drain');
    }
  } catch (e) {
    if (!challenge && ['ENOENT', 'ECONNREFUSED'].includes(e.code)) return null;
    throw Error('locked');
  } finally {
    socket.destroy();
    key.fill(0);
  }
  throw Error('locked');
}

export async function startSession(root, session, permissions, approve, ttl = 900000) {
  const key = randomBytes(32);
  const sockets = new Set();
  let expires = Date.now() + ttl,
    closed = false,
    timer,
    monitor,
    published = false,
    finish;
  const done = new Promise((resolve) => {
    finish = resolve;
  });
  const status = () => ({
    unlocked: true,
    project: root,
    permissions,
    expiresAt: expires === Infinity ? null : new Date(expires).toISOString(),
  });
  async function close(except) {
    if (closed) return done;
    closed = true;
    clearTimeout(timer);
    clearInterval(monitor);
    server.close();
    for (const socket of sockets) if (socket !== except) socket.destroy();
    session.key.fill(0);
    try {
      if (published && (await load(root))?.key.equals(key)) await fs.unlink(tokenPath(root));
    } catch {
      console.error('Could not remove the expired session token.');
    } finally {
      key.fill(0);
      finish();
    }
  }
  function touch() {
    clearTimeout(timer);
    expires = Date.now() + ttl;
    if (ttl === Infinity) return;
    timer = setTimeout(() => void close(), ttl);
  }
  async function handle(socket) {
    const controller = new AbortController();
    socket.on('close', () => {
      sockets.delete(socket);
      controller.abort();
    });
    socket.on('error', () => socket.destroy());
    const challenge = randomBytes(32).toString('hex');
    let seq = 0;
    const packet = (data) => seal(key, challenge + ':' + seq++, data);
    socket.setTimeout(5000, () => socket.destroy());
    socket.write(challenge + '\n');
    for await (const line of frames(socket, 2 * 1024 * 1024)) {
      const req = open(key, challenge, line);
      check(req.project === libraryIdentityKey(root), 'locked');
      socket.setTimeout(0);
      let response,
        revoke = false;
      const current = { ...session, key: Buffer.from(session.key) };
      try {
        check(!closed && Date.now() < expires, 'locked');
        await verifySession(root, current);
        check(!closed, 'locked');
        if (req.op === 'lock') {
          revoke = true;
          response = success({ unlocked: false });
        } else if (req.op === 'status') response = success(status(), session);
        else {
          const output = (data, source) => {
            if (!closed && !socket.destroyed && !socket.write(packet(data))) {
              source.pause();
              socket.once('drain', () => source.resume());
            }
          };
          response = await operate(root, current, permissions, req, {
            approve,
            output,
            signal: controller.signal,
          });
          if (!closed) {
            if (['add', 'edit', 'delete'].includes(req.op) && !req.dryRun)
              session.backupFailed = current.backupFailed;
            if (!permissions.grants) touch();
          }
        }
      } catch (e) {
        response = failure(e);
        revoke = e.message === 'locked';
      } finally {
        current.key.fill(0);
      }
      if (closed || socket.destroyed) return;
      const message = packet(response);
      if (revoke) await close(socket);
      socket.end(message);
      await once(socket, 'finish');
      return;
    }
  }
  const server = net.createServer((socket) => {
    sockets.add(socket);
    handle(socket).catch(() => socket.destroy());
  });
  server.maxConnections = 32;
  try {
    server.listen(address(key));
    await once(server, 'listening');
    await publish(root, key);
    published = true;
    touch();
    monitor = setInterval(() => verifySession(root, session).catch(() => close()), 5000);
    return { close: () => close(), done, status };
  } catch (e) {
    await close();
    throw e;
  }
}
