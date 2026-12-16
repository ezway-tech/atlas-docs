import '../helpers/environment.mjs';
import { seedDemo } from '../../setup/seed-demo.mjs';
import { browserOptions } from '../helpers/browser.mjs';
import { appRequire } from '../../dependencies.mjs';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

import * as vault from '../../../app/src/library/vault.mjs';
const { chromium } = appRequire('@playwright/test');
const root = await fs.mkdtemp(path.join(tmpdir(), 'atlas-table-ui-'));
const backups = await fs.mkdtemp(path.join(tmpdir(), 'atlas-secret-copies-'));
process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = backups;
const origin = 'http://127.0.0.1:3178';
let browser,
  server,
  logs = '',
  page;
try {
  await seedDemo(root);
  const pass = 'example password';
  const session = await vault.initialize(root, pass);
  await vault.save(root, session, {
    id: 'demo',
    key: 'Demo login',
    value: 'isolated-test',
    category: 'Test',
    tags: '',
  });
  const file = path.join(root, 'docs/start/expandable-table.md');
  server = spawn(
    process.execPath,
    [
      'node_modules/next/dist/bin/next',
      process.env.ATLAS_TABLE_DEV ? 'dev' : 'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      '3178',
    ],
    {
      env: {
        ...process.env,
        DATA_DIR: root,
        ATLAS_DIST_DIR: process.env.ATLAS_DIST_DIR || 'test-results/builds/xt',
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
  const context = await browser.newContext({ locale: 'en-US' });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(150000);
  page.on('pageerror', (e) => console.error(e.message));

  await page.goto(origin + '/docs/start/expandable-table', { waitUntil: 'domcontentloaded' });
  const first = page.locator('.xt').first();
  const modal = page.locator('.xt-editor');
  const click = (scope, name) => scope.getByRole('button', { name, exact: true }).click();
  const save = async () => {
    const response = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/api/docs/'),
    );
    await click(modal, 'Save');
    assert.equal((await response).status(), 200);
    await modal.waitFor({ state: 'hidden' });
  };
  await first.waitFor();
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.dataset.uiPalette = 'atlas-light';
  });
  assert.equal(await page.locator('.xt').count(), 3);
  await page.getByRole('button', { name: 'View fullscreen', exact: true }).first().click();
  await page.locator('.expanded-preview .xt').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.expanded-preview').waitFor({ state: 'hidden' });
  const other = await context.newPage();
  await other.goto(page.url());
  await other.locator('.xt').first().waitFor();
  await other.getByRole('button', { name: 'Add row', exact: true }).first().click();
  await other.locator('.xt-editor').getByLabel('System').fill('Stale draft');
  await click(first, 'System');
  await first.getByRole('searchbox').fill('service catalog');
  await first.getByText('ITSM', { exact: true }).click();
  const capture = async (name, scope) => {
    if (process.env.ATLAS_TABLE_SHOTS)
      await scope.screenshot({ path: 'test-results/xt-' + name + '.png', animations: 'disabled' });
  };
  await capture('details', first);
  const toolbarHeights = await first
    .locator('.xt-toolbar')
    .evaluate((el) =>
      ['input', '.ui-select-trigger'].map((selector) => el.querySelector(selector).offsetHeight),
    );
  assert.equal(toolbarHeights[0], toolbarHeights[1]);
  await click(first, 'Edit');
  await modal.getByLabel('Notes').fill('Saved note');
  await click(modal, 'Choose secret');
  await page.getByLabel('Master password', { exact: true }).fill(pass);
  await click(page, 'Unlock');
  await page.locator('.atlas-vault').getByText('Demo login', { exact: true }).click();
  await click(page.locator('.atlas-vault').last(), 'Insert reference');
  await save();
  const source = await fs.readFile(file, 'utf8');
  assert.ok(source.includes('[[secret:demo]]') && !source.includes('isolated-test'));
  assert.ok(
    (await fs.readdir(path.join(root, 'history/start/expandable-table'))).some((f) => f.endsWith('.md')),
  );
  const conflict = other.waitForResponse((r) => r.request().method() === 'PUT');
  await click(other.locator('.xt-editor'), 'Save');
  assert.equal((await conflict).status(), 409);
  await other.locator('.xt-editor [role=alert]').waitFor();
  assert.equal(await fs.readFile(file, 'utf8'), source);
  await other.close();
  await page.reload();
  await first.getByText('ITSM', { exact: true }).click();
  await first.getByText('Saved note').waitFor();
  await page.getByRole('button', { name: 'Edit rows', exact: true }).first().click();
  const checkLayout = async () => {
    await modal.waitFor();
    const metrics = await modal.evaluate((el) => {
      const body = el.querySelector('.xt-body');
      const rect = (selector) => el.querySelector(selector).getBoundingClientRect();
      return {
        overlap: rect('.xt-body').bottom - rect('.utility-footer').top,
        overflow: Math.max(body.scrollWidth - body.clientWidth, el.scrollWidth - el.clientWidth),
        heightDiff: rect('.xt-secret').height - rect('.xt-cell input').height,
        notesDiff: rect('.xt-record').width - rect('.xt-cell textarea').width,
      };
    });
    assert.ok(
      metrics.overlap <= 0 &&
        metrics.overflow <= 1 &&
        Math.abs(metrics.heightDiff) <= 1 &&
        Math.abs(metrics.notesDiff) <= 1,
      JSON.stringify(metrics),
    );
  };
  await checkLayout();
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.dataset.uiPalette = 'atlas-light';
  });
  assert.ok(await modal.locator('header h2').evaluate((el) => el === document.activeElement));
  await capture('batch', modal);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.evaluate(() => {
    document.documentElement.dataset.uiPalette = 'atlas-navy';
    document.documentElement.dataset.uiSize = 'xlarge';
  });
  await checkLayout();
  await capture('mobile', modal);
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.dataset.uiPalette = 'atlas-light';
    document.documentElement.dataset.uiSize = 'standard';
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await modal.getByLabel('System').first().fill('New HR');
  await modal.getByLabel('System').nth(1).fill('New ITSM');
  await click(modal, 'Add row');
  await modal.getByLabel('System').last().fill('Extra');
  await save();
  await first.getByText('New HR').waitFor();
  await first.getByText('New ITSM').waitFor();
  await first.getByText('Extra').click();
  await click(first, 'Delete');
  await click(modal, 'Delete');
  await first.getByText('Extra').waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 820 });
  await page.getByRole('button', { name: 'Add row', exact: true }).first().click();
  await modal.getByLabel('System').fill('Mobile');
  await save();
  await first.getByText('Mobile').waitFor();
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole('button', { name: 'Configure table', exact: true }).first().click();
  await capture('config', modal);
  await modal.getByLabel('Name', { exact: true }).first().fill('Application');
  await save();
  await click(first, 'Application');
  await page.getByRole('button', { name: 'Edit rows', exact: true }).first().click();
  await modal.getByLabel('Application').first().fill('Cancel me');
  await click(modal, 'Cancel');
  await page.locator('.ui-confirm .danger').click();
  await modal.waitFor({ state: 'hidden' });
  assert.ok(!(await fs.readFile(file, 'utf8')).includes('Cancel me'));
  await click(page, 'Edit');
  await click(page, 'Expandable table');
  await modal.getByLabel('Expandable table', { exact: true }).fill('Created table');
  await click(modal, 'Save');
  await page.locator('#save-button').click();
  await appRequire('@playwright/test')
    .expect.poll(() => fs.readFile(file, 'utf8'))
    .toContain('Created table');
  assert.ok((await fs.readFile(file, 'utf8')).startsWith('---'));
  await page.reload();
  await page.locator('.xt').nth(3).waitFor();
  console.log('Expandable table UI passed');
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
  await fs.rm(backups, { recursive: true, force: true, maxRetries: 4 });
}
