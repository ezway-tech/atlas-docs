import { randomBytes } from 'node:crypto';
import { agentState, grantAgent, stopAgent } from '@/cli/commands/agent-access.mjs';
import * as vault from '@/library/vault.mjs';

type Session = { root: string; key: Buffer; version: string; expires: number; backupFailed?: boolean };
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
    const { op, password, oldPassword, record, id, archive, selections, hours } = await req.json();
    const stored = sessions.get(token);
    const valid = stored && stored.root === root && stored.expires > Date.now();
    if (stored && !valid) revoke(token);
    // An overlapping lock must never zero a key while a write is using it.
    const session = valid ? {...stored, key: (requestKey = Buffer.from(stored.key))} : undefined;
    if (op === 'status') return reply({ exists: await vault.exists(root), readOnly, unlocked: !!valid });
    if (op === 'lock' || op === 'leave') {
      revoke(token);
      if (op === 'lock' && valid) await stopAgent(root);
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
              result = { backupFailed: session.backupFailed };
            }
          }
          for (const [key, s] of sessions) if (s.root === root) revoke(key);
          await stopAgent(root);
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
        return reply({ token: key, backupFailed: next.backupFailed });
      } finally {
        unlocking = false;
      }
    }
    if (!session || !valid) return reply({ error: 'locked' }, 401);
    if (op !== 'list' && op !== 'agentState' && stored) stored.expires = Date.now() + ttl;
    switch (op) {
      case 'agentState':
        return reply(await agentState(root));
      case 'agentGrant':
        return reply(await grantAgent(root, session, selections, hours,
          () => sessions.get(token) === stored && stored.expires > Date.now()));
      case 'agentStop':
        await stopAgent(root);
        return reply({});
      case 'list':
        return reply(await vault.list(root, session));
      case 'get':
        return reply(await vault.get(root, session, id));
      case 'save':
      case 'delete':
        return reply({ id: await vault.save(root, session, record, op === 'delete'), backupFailed: session.backupFailed });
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
