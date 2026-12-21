import { randomBytes } from 'node:crypto';
import { operate, failure, success, check } from '@/cli/commands/secret-agent.mjs';
import * as vault from '@/library/vault.mjs';

type Session = { root: string; key: Buffer; version: string; expires: number; backupFailed?: boolean; backupAccessDenied?: boolean };
const sessions = new Map<string, Session>();
const ttl = 15 * 60_000;
let unlocking = false;
function revoke(token: string) {
  sessions.get(token)?.key.fill(0);
  sessions.delete(token);
}
setInterval(() => {
  for (const [token, s] of sessions) if (s.expires <= Date.now()) revoke(token);
}, 15_000).unref();
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export async function vaultRequest(req: Request, root: string, readOnly: boolean) {
  const token = req.headers.get('x-vault-token') || '';
  let requestKey: Buffer | undefined;
  try {
    const { op, password, oldPassword, record, id, archive, name, scope, minutes } = await req.json();
    const stored = sessions.get(token);
    const valid = stored && stored.root === root && stored.expires > Date.now();
    if (stored && !valid) revoke(token);
    // An overlapping lock must never zero a key while a write is using it.
    const session = valid ? {...stored, key: (requestKey = Buffer.from(stored.key))} : undefined;
    if (op === 'status') return reply({ exists: await vault.exists(root), readOnly, unlocked: !!valid });
    if (op === 'lock' || op === 'leave') {
      revoke(token);
      return reply({});
    }
    if (readOnly && !['unlock', 'list', 'get', 'backup', 'touch'].includes(op))
      return reply({ error: 'readonly' }, 403);
    if (['unlock', 'init', 'restore', 'password', 'generate', 'recover'].includes(op)) {
      if (unlocking) return reply({ error: 'conflict' }, 409);
      unlocking = true;
      try {
        if (op === 'password' || op === 'generate' || op === 'recover') {
          let result;
          if (op === 'recover') {
            result = await vault.recoverPassword(root, oldPassword, password);
          } else {
            if (!session) return reply({ error: 'locked' }, 401);
            if (op === 'generate') result = await vault.createRecoveryCode(root, session, password);
            else {
              await vault.changePassword(root, session, oldPassword, password);
              result = vault.backupStatus(session);
            }
          }
          for (const [key, s] of sessions) if (s.root === root) revoke(key);
          return reply(result);
        }
        const next =
          op === 'init'
            ? await vault.initialize(root, password)
            : op === 'restore'
              ? await vault.restore(root, password, archive)
              : await vault.unlock(root, password, !readOnly);
        revoke(token);
        const key = randomBytes(32).toString('hex');
        sessions.set(key, { ...next, root, expires: Date.now() + ttl });
        return reply({ token: key, ...vault.backupStatus(next) });
      } finally {
        unlocking = false;
      }
    }
    if (!session || !valid) return reply({ error: 'locked' }, 401);
    if (op !== 'list' && op !== 'tokens' && stored) stored.expires = Date.now() + ttl;
    switch (op) {
      case 'tokens':
        return reply(await vault.listAccessTokens(root, session));
      case 'tokenCreate': {
        const url = new URL(req.url);
        const port = Number(req.headers.get('host')?.split(':').pop() || url.port || 80);
        return reply(await vault.issueAccessToken(root, session, port, { name, scope, minutes }));
      }
      case 'tokenRevoke':
        await vault.revokeAccessToken(root, session, id);
        return reply({});
      case 'list':
        return reply(await vault.list(root, session));
      case 'get':
        return reply(await vault.get(root, session, id));
      case 'save':
      case 'delete':
        return reply({ id: await vault.save(root, session, record, op === 'delete'), ...vault.backupStatus(session) });
      case 'backup':
        return reply(await vault.backup(root, session));
      case 'touch':
        return reply({});
      default:
        return reply({ error: 'invalid' }, 400);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid';
    if (message === 'locked') revoke(token);
    return reply(
      { error: ['auth', 'missing', 'conflict', 'locked'].includes(message) ? message : 'invalid' },
      message === 'conflict' ? 409 : 400,
    );
  } finally {
    requestKey?.fill(0);
  }
}

// Token requests never share the browser session or launch programs on the server.
export async function tokenRequest(req: Request, root: string, readOnly: boolean) {
  let session;
  try {
    const auth = req.headers.get('authorization') || '';
    check(auth.startsWith('Bearer '), 'auth');
    session = await vault.authenticateAccessToken(root, auth.slice(7));
    if (!session) return reply(failure(Error('auth')), 403);
    const { op, target, category, tag, input, dryRun } = await req.json();
    const permissions = { read: true, write: session.meta.scope === 'full' && !readOnly, token: true };
    if (op === 'status') return reply(success({ unlocked: true, permissions, expiresAt: session.meta.expiresAt }, session));
    check(['list', 'search', 'get', 'ref', 'add', 'edit', 'delete'].includes(op), 'denied');
    return reply(await operate(root, session, permissions,
      { op, target, category, tag, input, dryRun, nonInteractive: true },
      { approve: () => false, output: () => {}, signal: req.signal }));
  } catch (error) {
    return reply(failure(error), 403);
  } finally {
    session?.key.fill(0);
  }
}
