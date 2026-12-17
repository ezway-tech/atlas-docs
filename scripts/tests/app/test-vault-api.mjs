import '../helpers/environment.mjs';
import { appRequire } from '../../dependencies.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { initializeFolder } from '../../../app/src/library/folder-project.mjs';

test('Vault API scopes sessions by project, guards writes and expires idle sessions', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-session-check-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'api.mjs');
  process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = path.join(dir, 'backups');
  await appRequire('esbuild').build({
    entryPoints: ['src/lib/vault-api.ts'],
    tsconfig: 'tsconfig.json',
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: file,
  });
  const { vaultRequest } = await import(pathToFileURL(file));
  const root = path.join(dir, 'project');
  await fs.mkdir(root);
  await initializeFolder(root);
  const password = 'local test password';
  async function call(op, token = '', body = {}, readonly = false, project = root) {
    const req = new Request('http://localhost/api/secrets', {
      method: 'POST',
      headers: { 'x-vault-token': token },
      body: JSON.stringify({ op, ...body }),
    });
    const result = await vaultRequest(req, project, readonly);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    return { status: result.status, data: await result.json() };
  }
  assert.equal((await call('init', '', { password }, true)).status, 403);
  const { token } = (await call('init', '', { password })).data;
  assert.ok(token);
  assert.equal((await call('get', '')).status, 401);
  assert.equal((await call('save', token, {}, true)).status, 403);
  assert.equal((await call('touch', token, {}, true)).status, 200);
  const record = {
    id: 'example',
    key: 'Example',
    value: 'line 1\nline 2',
    category: 'prod/app',
    tags: 'web',
  };
  process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = file;
  const saved = await call('save', token, { record });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.backupFailed, true);
  process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = path.join(dir, 'backups');
  const [summary] = (await call('list', token)).data;
  assert.equal(summary.category, record.category);
  assert.ok(!('value' in summary));
  assert.equal((await call('get', token, { id: record.id })).data.value, record.value);
  assert.equal((await call('list', token, {}, false, dir)).status, 401);
  const unlocked = (await call('unlock', '', { password })).data;
  assert.equal(unlocked.backupFailed, false);
  const next = unlocked.token;
  const clock = Date.now();
  t.mock.method(Date, 'now', () => clock + 899000);
  assert.equal((await call('list', next)).status, 200);
  Date.now.mock.mockImplementation(() => clock + 901000);
  assert.equal((await call('list', next)).status, 401);
  const key = (await call('unlock', '', { password })).data.token;
  await call('lock', key);
  assert.equal((await call('backup', key)).status, 401);
  assert.equal((await call('generate', '', { password })).status, 401);
  const active = (await call('unlock', '', { password })).data.token;
  assert.equal((await call('generate', active, { password }, true)).status, 403);
  const { code } = (await call('generate', active, { password })).data;
  assert.ok(code);
  assert.equal((await call('list', active)).status, 401);
  const reset = { oldPassword: code, password: password + '2' };
  assert.equal((await call('recover', '', reset, true)).status, 403);
  assert.equal((await call('recover', '', reset)).status, 200);
  assert.equal((await call('recover', '', reset)).status, 400);
});
