import '../helpers/environment.mjs';
import { browserOptions } from '../helpers/browser.mjs';
import { appRequire } from '../../dependencies.mjs';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { emptyDatabase } from '../../../app/src/library/schema.mjs';
import * as vault from '../../../app/src/library/vault.mjs';
const { chromium } = appRequire('@playwright/test');
const root = await fs.mkdtemp(path.join(tmpdir(), 'atlas-secret-ui-'));
const origin = 'http://127.0.0.1:3159';
let browser,
  server,
  logs = '',
  page;
try {
  for (const dir of ['docs', 'uploads', 'history']) await fs.mkdir(path.join(root, dir));
  await fs.writeFile(path.join(root, 'db.json'), JSON.stringify(emptyDatabase()));
  await fs.mkdir(path.join(root, 'docs', 'tests'));
  await fs.writeFile(
    path.join(root, 'docs', 'tests', 'secrets.md'),
    '# Vault test\n\n| Ref |\n| --- |\n| [[secret:demo.password]] |\n\n```html\n<p>[[secret:demo]]</p>\n```\n',
  );
  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3159'],
    {
      env: {
        ...process.env,
        DATA_DIR: root,
        ATLAS_DIST_DIR: process.env.ATLAS_DIST_DIR || '.next-npm-release',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  server.stdout.on('data', (d) => (logs += d));
  server.stderr.on('data', (d) => (logs += d));
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error(logs);
    try {
      if ((await fetch(origin + '/api/health')).ok) break;
    } catch {}
    await delay(200);
  }
  assert.equal((await fetch(origin + '/api/secrets', { method: 'POST', body: '{}' })).status, 403);
  browser = await chromium.launch(browserOptions);
  page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(9000);
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto(origin + '/workspace', { waitUntil: 'domcontentloaded' });
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Utilities').click();
  await page.getByRole('menuitem', { name: 'Secret Manager' }).click();
  const pass = 'example password';
  await page.getByLabel('Master password', { exact: true }).fill(pass);
  await page.getByLabel('Repeat password').fill(pass);
  await button('Create vault').click();
  await page.getByLabel('Template', { exact: true }).selectOption('login');
  await button('Add entry').click();
  await page.getByLabel('Name', { exact: true }).fill('First login');
  await page.getByLabel('password', { exact: true }).fill('sample-value');
  await button('Save').click();
  await page.getByText('First login', { exact: true }).waitFor();
  const session = await vault.unlock(root, pass);
  const [item] = await vault.list(root, session);
  assert.equal((await vault.get(root, session, item.id)).fields[1].value, 'sample-value');
  await vault.save(root, session, {
    id: 'demo',
    name: 'Second login',
    folder: '',
    template: false,
    tags: '',
    notes: '',
    fields: [{ key: 'password', label: 'Password', type: 'password', value: 'isolated-test' }],
  });
  await page.getByText('Second login', { exact: true }).waitFor();
  await button('Lock').click();
  await button('Unlock').waitFor();
  await page.locator('.atlas-vault').getByRole('button', { name: 'Close' }).click();
  await page.goto(origin + '/docs/tests/secrets', { waitUntil: 'domcontentloaded' });
  await page.locator('table .vault-link').first().click();
  await page.getByLabel('Master password', { exact: true }).fill(pass);
  await button('Unlock').click();
  await button('Reveal').click();
  await page.getByText('isolated-test', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  const frame = page.frames().find((f) => f.parentFrame()?.parentFrame());
  assert.ok(frame, 'HTML frame');
  assert.ok(!(await frame.content()).includes('isolated-test'));
  await frame.getByRole('button', { name: /Secret/ }).click();
  await page.locator('.atlas-vault').getByText('Second login', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await button('Edit').first().click();
  await page.locator('.mode-tabs').getByText('Source', { exact: true }).click();
  await button('Insert reference').click();
  await page.locator('.atlas-vault').getByText('First login', { exact: true }).click();
  await button('Insert full reference').click();
  const saved=page.waitForResponse(r=>r.request().method()==='PUT' && r.url().includes('/api/docs/'));
  await page.locator('#save-button').click();
  const response=await saved;
  assert.equal(response.status(),200,await response.text());
  await appRequire('@playwright/test').expect.poll(
    () => fs.readFile(path.join(root, 'docs', 'tests', 'secrets.md'), 'utf8')
  ).toContain('[[secret:' + item.id + ']]');
  const source = await fs.readFile(path.join(root, 'docs', 'tests', 'secrets.md'), 'utf8');
  assert.ok(source.includes('[[secret:' + item.id + ']]'));
  assert.ok(!source.includes('sample-value'));
  console.log('Vault UI, sync, Markdown, picker and HTML passed');
} catch (e) {
  console.error(
    logs.slice(-800),
    page?.url(),
    await page
      ?.locator('body')
      .innerText()
      .catch(() => ''),
  );
  throw e;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const exit = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exit;
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 4 });
}
