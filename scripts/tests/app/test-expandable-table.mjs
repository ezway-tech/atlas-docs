import '../helpers/environment.mjs';
import { upgradeProject } from '../../../app/src/lib/table-upgrade.mjs';
import * as core from '../../../app/src/library/index.mjs';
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
  const env = { ATLAS_DOCS_REGISTRY_DIR: path.join(backups, 'registry') };
  const migration = await upgradeProject(core, root, { env });
  assert.equal(migration.count, 7);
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
  await fs.writeFile(path.join(root, 'docs/start/table-merge-check.md'), [
    '---', 'title: Merge check', '---', '',
    '| ID | Region | Office | First Name | Last Name | Phone |',
    '|---|---|---|---|---|---|',
    '| 10 | Western | Calgary | Ethan | Smith | 555-4562 |',
    '| 15 | Eastern | Victoria | Jacob | Smith | 555-4563 |',
    '| 20 | Northern | Ontario | Logan | Smith | 555-4564 |',
  ].join('\n'));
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
  const tableBar = (target = page, index = 0) => target.locator('.st-end-actions').nth(index);
  const save = async (index = 0) => {
    const response = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/api/docs/'),
    );
    await click(tableBar(page, index), 'Save');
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
  const editTable = (target, index = 0) => click(target.locator('.st-end-actions').nth(index), 'Edit table');
  const textCell = first.getByText('ITSM', { exact: true });
  assert.equal(await first.locator('[draggable=true], .st-select').count(), 0);
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().includes('/api/docs/')) writes.push(request.url());
  });
  const copyCell = async () => {
    await textCell.scrollIntoViewIfNeeded();
    const range = await textCell.evaluate(el => {
      const text = document.createRange();
      text.selectNodeContents(el);
      const rect = text.getBoundingClientRect();
      return [rect.left + 1, rect.top + rect.height / 2, rect.right - 1];
    });
    await page.mouse.move(range[0], range[1]);
    await page.mouse.down();
    await page.mouse.move(range[2], range[1], { steps: 8 });
    await page.mouse.up();
    assert.match(await page.evaluate(() => getSelection().toString()), /TS/);
    await page.keyboard.press('Control+c');
  };
  await copyCell();
  await textCell.dblclick();
  assert.deepEqual(writes, []);
  assert.equal(await first.locator('.st-tools input, .xt-edit').count(), 0);
  await page.evaluate(() => getSelection().removeAllRanges());
  const expanded = first.locator('tr[data-open=true] .st-control button[aria-expanded]');
  if (await expanded.count()) await expanded.first().click();
  await editTable(page);
  assert.equal(await first.locator('tr[draggable=true], th[draggable=true]').count(), 0);
  await copyCell();
  await page.evaluate(() => getSelection().removeAllRanges());
  assert.deepEqual(writes, []);
  const rowHandles = first.locator('tbody .st-grip');
  const colHandles = first.locator('thead .st-grip');
  const undoMove = async () => click(page.locator('.st-end-actions').first(), 'Undo');
  await rowHandles.first().dragTo(rowHandles.nth(1));
  await first.locator('tbody tr').first().getByText('ITSM', { exact: true }).waitFor();
  await undoMove();
  await first.locator('tbody tr').first().getByText('HR Portal', { exact: true }).waitFor();
  await colHandles.first().dragTo(colHandles.nth(1));
  await first.locator('th[aria-sort]').first().getByText('Module', { exact: true }).waitFor();
  await undoMove();
  await first.locator('th[aria-sort]').first().getByText('System', { exact: true }).waitFor();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.locator('.xt').first().waitFor();
  await editTable(other);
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
  await first.locator('.xt-edit').click();
  await modal.getByLabel('Notes').fill('Saved note');
  await click(modal, 'Choose secret');
  await page.getByLabel('Master password', { exact: true }).fill(pass);
  await click(page, 'Unlock');
  await page.locator('.atlas-vault').getByText('Demo login', { exact: true }).click();
  await click(page.locator('.atlas-vault').last(), 'Insert reference');
  await click(modal, 'Apply');
  assert.deepEqual(writes, []);
  await save();
  assert.equal(writes.length, 1);
  const source = await fs.readFile(file, 'utf8');
  assert.ok(source.includes('[[secret:demo]]') && !source.includes('isolated-test'));
  assert.ok(
    (await fs.readdir(path.join(root, 'history/start/expandable-table'))).some((f) => f.endsWith('.md')),
  );
  const conflict = other.waitForResponse((r) => r.request().method() === 'PUT');
  await click(other.locator('.xt-editor'), 'Apply');
  await click(tableBar(other), 'Save');
  assert.equal((await conflict).status(), 409);
  await other.locator('.xt [role=alert]').waitFor();
  assert.equal(await fs.readFile(file, 'utf8'), source);
  await other.locator('.xt').first().getByText('Stale draft').waitFor();
  await click(tableBar(other), 'Cancel');
  await other.close();
  await page.reload();
  await editTable(page);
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
        heightDiff: Math.max(
          Math.abs(rect('.xt-secret').height - rect('.xt-cell input').height),
          Math.abs(rect('.xt-secret').height - rect('.xt-cell[data-type="text"] textarea').height),
        ),
        notesDiff: rect('.xt-record').width - rect('.xt-cell[data-type="notes"] textarea').width,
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
  await click(modal, 'Apply');
  await first.getByText('New HR').waitFor();
  await first.getByText('New ITSM').waitFor();
  await first.getByText('Extra').click();
  await first.locator('tr.xt-summary').filter({ hasText: 'Extra' }).locator('xpath=following-sibling::tr[1]').locator('.xt-delete').click();
  await click(modal, 'Delete');
  await first.getByText('Extra').waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 820 });
  await page.getByRole('button', { name: 'Add row', exact: true }).first().click();
  await modal.getByLabel('System').fill('Mobile');
  await click(modal, 'Apply');
  await first.getByText('Mobile').waitFor();
  await page.setViewportSize({ width: 1280, height: 860 });
  const more = first.locator('.st-table-actions [aria-haspopup=menu]');
  await more.press('Enter');
  const menuItem = name => page.getByRole('menuitem', { name, exact: true });
  await menuItem('Paste').waitFor();
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  await menuItem('Paste').waitFor({state:'hidden'});
  await more.press('Space');
  const picker = page.waitForEvent('filechooser');
  await menuItem('Import CSV / TSV').click();
  await (await picker).setFiles([]);
  await page.getByRole('menu').waitFor({state:'hidden'});
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  await page.getByRole('button', { name: 'Configure table', exact: true }).first().click();
  await capture('config', modal);
  const column = modal.locator('.xt-column').first();
  assert.ok(await column.evaluate((el) => {
    const top = (selector) => el.querySelector(selector).getBoundingClientRect().top;
    return Math.abs(top('input') - top('.ui-select-trigger')) < 2;
  }));
  await page.setViewportSize({ width: 390, height: 820 });
  await page.evaluate(() => {
    document.documentElement.dataset.uiPalette = 'atlas-navy';
    document.documentElement.dataset.uiSize = 'xlarge';
  });
  await capture('config-mobile', modal);
  assert.ok(await modal.evaluate((el) => {
    const body = el.querySelector('.xt-body');
    return body.scrollWidth <= body.clientWidth + 1 &&
      el.querySelector('.utility-footer').getBoundingClientRect().bottom <= innerHeight;
  }));
  await page.evaluate(() => {
    document.documentElement.dataset.uiPalette = 'atlas-light';
    document.documentElement.dataset.uiSize = 'standard';
  });
  await page.setViewportSize({ width: 1280, height: 860 });
  await modal.getByLabel('Name', { exact: true }).first().fill('Application');
  await click(modal, 'Apply');
  await click(first, 'Application');
  await page.getByRole('button', { name: 'Edit rows', exact: true }).first().click();
  await modal.getByLabel('Application').first().fill('Cancel me');
  await click(modal, 'Cancel');
  await page.locator('.ui-confirm .danger').click();
  await modal.waitFor({ state: 'hidden' });
  assert.ok(!(await fs.readFile(file, 'utf8')).includes('Cancel me'));
  await save();
  await page.locator('.st-end-actions').first().getByRole('button', {name:'Edit table'}).waitFor();
  await click(page, 'Edit');
  assert.equal(await page.locator('.breadcrumbs [aria-label="Smart Table"]').count(), 0);
  await click(page.locator('.format-bar'), 'Smart Table');
  await modal.getByLabel('Smart Table', { exact: true }).fill('Created table');
  await click(modal, 'Save');
  await page.locator('#save-button').click();
  await page.locator('.editor-top').waitFor({ state: 'hidden' });
  await page.locator('.breadcrumbs').getByRole('button',{name:'Edit',exact:true}).waitFor();
  await appRequire('@playwright/test')
    .expect.poll(() => fs.readFile(file, 'utf8'))
    .toContain('Created table');
  assert.ok((await fs.readFile(file, 'utf8')).startsWith('---'));
  await page.reload();
  await page.locator('.xt').nth(3).waitFor();
  await page.goto(origin + '/docs/start/smart-table');
  await page.locator('.xt').nth(13).waitFor();
  const smart = page.locator('.xt');
  assert.equal(await smart.count(), 14);
  const contactsSample = smart.last();
  assert.equal(await contactsSample.locator('th[colspan="3"]').innerText(), 'Contact Info');
  assert.equal(await contactsSample.locator('td[rowspan="4"]').innerText(), 'Western');
  assert.equal(await contactsSample.locator('td[colspan="2"]').innerText(), 'Shared reception');
  assert.equal(await contactsSample.locator('.st-multiline').innerText(), '555-0101\nExt. 24');
  const cards = page.locator('.expandable-preview').filter({ has: page.locator('.st') });
  const layout = () =>
    cards.evaluateAll((nodes) =>
      nodes.map((card) => {
        const header = card.querySelector('.preview-header');
        const actions = header.querySelector('.preview-header-actions');
        const rect = header.getBoundingClientRect();
        const centers = [header.querySelector('.preview-header-label'), ...actions.children].map((child) => {
          const box = child.getBoundingClientRect();
          return box.top + box.height / 2;
        });
        return {
          name: header.querySelector('.preview-header-label').textContent,
          width: rect.width,
          overflow: Math.max(header.scrollWidth - header.clientWidth, card.scrollWidth - card.clientWidth),
          lines: Math.round(Math.max(...centers) - Math.min(...centers)),
        };
      }),
    );
  await page.setViewportSize({ width: 1810, height: 920 });
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.dataset.uiPalette = 'atlas-light';
  });
  await capture('wide', cards.first());
  const sales = cards.nth(1);
  const checkPanels = async (size) => {
    for (const [key, name] of Object.entries({
      columns: /^Columns /, filter: 'Search & filter', sort: 'Sort',
    })) {
      const trigger = sales.getByRole('button', { name, exact: true });
      await trigger.click();
      const panel = sales.locator('.st-panel');
      await panel.waitFor();
      await capture(size + '-' + key, sales);
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), size + key);
      if (key === 'filter' && size === 'wide') {
        const boxes = await panel.locator('.st-rule > *').evaluateAll((nodes) =>
          nodes.map((n) => [n.offsetTop, n.offsetHeight]));
        assert.equal(new Set(boxes.slice(0, 3).map(String)).size, 1, JSON.stringify(boxes));
      }
      await trigger.click();
      await panel.waitFor({ state: 'hidden' });
    }
    const tools = sales.locator('.st-toolbar');
    assert.ok(await tools.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const more = tools.getByRole('button', { name: 'More' });
    await more.click();
    assert.equal(await menuItem('Paste').count(), 0);
    await capture(size + '-more', page.getByRole('menu'));
    await menuItem('Saved views').click();
    const views = sales.locator('.st-panel');
    await views.getByRole('textbox').fill('Test view');
    await click(views, 'Save');
    await click(views, 'Test view');
    await click(views, 'Delete');
    await click(views, 'Close');
    await views.waitFor({ state: 'hidden' });
  };
  await checkPanels('wide');
  const lanes = cards.locator('.st-lanes').first();
  assert.equal(await lanes.evaluate((el) => getComputedStyle(el).display), 'grid');
  for (const branch of await cards.locator('.st-branch button[aria-expanded]').all()) {
    await branch.click();
    assert.equal(await branch.getAttribute('aria-expanded'), 'false');
    await branch.click();
  }
  const calendar = cards.locator('.st-calendar-tools').first();
  for (const period of ['Day', 'Week', 'Month']) {
    await calendar.getByRole('combobox', { name: 'Calendar' }).click();
    await page.getByRole('option', { name: period, exact: true }).click();
    await cards.locator('.st-calendar.' + period.toLowerCase()).first().waitFor();
  }
  const mode = sales.getByRole('combobox', { name: 'Table view' });
  await mode.click();
  const choices = await page.getByRole('option').allTextContents();
  await page.keyboard.press('Escape');
  assert.equal(choices.length, 13);
  for (const choice of [...choices.slice(1), choices[0]]) {
    await mode.click();
    await page.getByRole('option', { name: choice, exact: true }).click();
    assert.equal(await mode.innerText(), choice);
    if (choice === 'Chart') {
      const kind = sales.getByRole('combobox', { name: 'Chart type' });
      await kind.click();
      const kinds = await page.getByRole('option').allTextContents();
      await page.keyboard.press('Escape');
      for (const name of kinds) {
        await kind.click();
        await page.getByRole('option', { name, exact: true }).click();
        assert.ok(await sales.locator('.reading-table-tools').evaluate(
          (el) => el.scrollWidth <= el.clientWidth + 1), name);
      }
    }
    if (choice === 'Grouped') {
      for (const toggle of await sales.locator('.st-group > button').all()) {
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        await toggle.click();
      }
    }
    await capture('mode-' + choices.indexOf(choice), sales);
  }
  await editTable(page, 1);
  await click(cards.nth(1), 'Configure table');
  await capture('config-sales', modal);
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  if (process.env.ATLAS_TABLE_SHOTS) console.log(await layout());
  for (const row of await layout()) {
    assert.ok(row.overflow <= 1, JSON.stringify(row));
    if (row.width >= 850) assert.ok(row.lines <= 1, JSON.stringify(row));
  }
  const checkboxes = smart.locator('table .st-select input, table td > input[type=checkbox]');
  assert.ok((await checkboxes.count()) > 0);
  const offsets = await checkboxes.evaluateAll((boxes) =>
    boxes.map((box) => {
      const cell = box.closest('th,td').getBoundingClientRect();
      const b = box.getBoundingClientRect();
      return [box.getAttribute('aria-label'), cell.top + cell.height / 2 - b.top - b.height / 2];
    }),
  );
  assert.deepEqual(
    offsets.filter(([, delta]) => Math.abs(delta) > 1),
    [],
  );
  await click(tableBar(page, 1), 'Cancel');
  await editTable(page);
  await smart.first().getByRole('checkbox', { name: '#1' }).check();
  const allRows = smart.first().getByRole('checkbox', { name: 'Select all rows on this page' });
  assert.ok(await allRows.evaluate((el) => el.indeterminate));
  await capture('selection', cards.first());
  await allRows.check();
  await allRows.uncheck();
  if (process.env.ATLAS_TABLE_SHOTS) {
    for (let i = 1; i < 13; i++) await capture('view-' + i, cards.nth(i));
  }
  await page.setViewportSize({ width: 390, height: 820 });
  await page.evaluate(() => {
    document.documentElement.dataset.uiPalette = 'atlas-navy';
    document.documentElement.dataset.uiSize = 'xlarge';
  });
  await capture('phone', cards.first());
  await checkPanels('phone');
  for (const row of await layout()) assert.ok(row.overflow <= 1, JSON.stringify(row));
  await page.evaluate(() => {
    document.documentElement.dataset.uiPalette = 'atlas-light';
    document.documentElement.dataset.uiSize = 'standard';
  });
  await page.setViewportSize({ width: 1280, height: 860 });
  await capture('compact', cards.first());
  const compact = await layout();
  if (process.env.ATLAS_TABLE_SHOTS) console.log('Compact', compact);
  for (const row of compact) assert.ok(row.overflow <= 1, JSON.stringify(row));
  assert.ok(!(await page.locator('body').innerText()).includes('<!--atlas-table'));
  await smart
    .nth(2)
    .getByText(/Revenue\s*102/)
    .waitFor();
  for (let i = 0; i < 4; i++) {
    await allRows.check();
    await click(smart.first(), 'Duplicate');
  }
  const pager = smart.first().locator('.st-pager');
  await pager.getByRole('combobox', { name: 'Rows per page' }).click();
  await page.getByRole('option', { name: '25', exact: true }).click();
  await click(pager, 'Next page');
  assert.match(await pager.innerText(), /2\s*\/\s*2/);
  await click(tableBar(), 'Cancel');
  await editTable(page, 1);
  const changeUnits = async () => {
    await smart.nth(1).getByText('12', { exact: true }).dblclick();
    await smart.nth(1).getByLabel('Units', { exact: true }).fill('13');
    await smart.nth(1).getByLabel('Units', { exact: true }).press('Enter');
    await smart.nth(1).getByText('13', { exact: true }).waitFor();
  };
  const priorWrites = writes.length;
  await changeUnits();
  await click(tableBar(page, 1), 'Undo');
  await changeUnits();
  await click(tableBar(page, 1), 'Cancel');
  await smart.nth(1).getByText('12', { exact: true }).waitFor();
  assert.equal(writes.length, priorWrites);
  await editTable(page, 1);
  await changeUnits();
  const saveButton = tableBar(page, 1).getByRole('button', { name: 'Save', exact: true });
  await saveButton.scrollIntoViewIfNeeded();
  const beforeSave = (await cards.nth(1).boundingBox()).y;
  await save(1);
  await smart.nth(2).getByText(/Revenue\s*106/).waitFor();
  const afterSave = (await cards.nth(1).boundingBox()).y;
  assert.ok(Math.abs(afterSave - beforeSave) < 5, JSON.stringify({ beforeSave, afterSave }));
  assert.equal(await smart.nth(1).locator('[draggable=true], .st-select').count(), 0);
  await page.goto(origin + '/docs/start/explore');
  const example = page.locator('.xt').first();
  await editTable(page);
  await example.getByText('Headings and table of contents', { exact: true }).dblclick();
  await example.getByLabel('Feature', { exact: true }).fill('New topic');
  await example.getByLabel('Feature', { exact: true }).press('Enter');
  await example.getByText('New topic', { exact: true }).waitFor();
  await save();
  const updated = await fs.readFile(path.join(root, 'docs/start/explore.md'), 'utf8');
  assert.ok(updated.includes('[Latte recipe](../menu/latte.md)'));
  await example.getByRole('link', { name: 'Latte recipe' }).waitFor();
  await page.goto(origin + '/docs/start/table-merge-check');
  const contacts = page.locator('.xt').first();
  const mergeDialog = page.getByRole('dialog', { name: 'Merge cells', exact: true });
  const mergeTrigger = contacts.getByRole('button', { name: 'Merge cells', exact: true });
  const choose = async (label, option) => {
    await mergeDialog.getByRole('combobox', { name: label, exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  };
  const { expect } = appRequire('@playwright/test');
  await editTable(page);
  await mergeTrigger.focus();
  await mergeTrigger.press('Enter');
  await expect(mergeDialog.locator('header h2')).toBeFocused();
  await choose('First row', '#1 · 10');
  await choose('Last row', '#2 · 15');
  await choose('First column', 'Region');
  await click(mergeDialog, 'Merge cells');
  await choose('First row', '#3 · 20');
  await choose('First column', 'Region');
  await choose('Last column', 'Office');
  await click(mergeDialog, 'Merge cells');
  await mergeDialog.getByRole('tab', { name: 'Data cells' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(mergeDialog.getByRole('tab', { name: 'Group headers' })).toHaveAttribute('aria-selected', 'true');
  await choose('First column', 'First Name');
  await choose('Last column', 'Phone');
  await mergeDialog.getByLabel('Group name').fill('Contact Info');
  await click(mergeDialog, 'Group headers');
  await page.keyboard.press('Escape');
  await expect(mergeTrigger).toBeFocused();
  const columnGroup = contacts.locator('th[scope=colgroup]');
  await expect(columnGroup).toHaveText('Contact Info');
  await expect(columnGroup).toHaveAttribute('colspan', '3');
  await expect(contacts.locator('th[rowspan="2"]').getByText('Region')).toBeVisible();
  await expect(contacts.locator('td[rowspan="2"]')).toHaveText('Western');
  await expect(contacts.locator('td[colspan="2"]')).toHaveText('Northern');
  await expect(contacts.getByText('Eastern', { exact: true })).toHaveCount(0);
  const office = contacts.getByRole('cell', { name: 'Calgary', exact: true });
  await office.focus();
  await page.keyboard.press('Enter');
  const editor = contacts.getByRole('textbox', { name: 'Office', exact: true });
  await expect(editor).toHaveValue('Calgary');
  await editor.press('End');
  await editor.press('Shift+Enter');
  await editor.pressSequentially('Floor 2');
  await editor.dblclick();
  await expect(editor).toHaveValue('Calgary\nFloor 2');
  await editor.press('Enter');
  await expect(contacts.locator('.st-multiline')).toHaveText('Calgary\nFloor 2', { useInnerText: true });
  await save();
  await page.reload();
  await expect(columnGroup).toHaveAttribute('colspan', '3');
  await expect(contacts.locator('td[rowspan="2"]')).toHaveText('Western');
  await expect(contacts.locator('td[colspan="2"]')).toHaveText('Northern');
  assert.equal(await contacts.locator('.st-multiline').innerText(), 'Calgary\nFloor 2');
  const view = page.locator('.expandable-preview').filter({ has: contacts }).getByRole('combobox', { name: 'Table view' });
  await view.click();
  await page.getByRole('option', { name: 'Expandable', exact: true }).click();
  await expect(contacts.locator('td[rowspan="2"]')).toHaveText('Western');
  const detailsToggle = contacts.getByRole('button', { name: 'Toggle details', exact: true }).first();
  await detailsToggle.click();
  await expect(contacts.getByText('Eastern', { exact: true })).toBeVisible();
  await detailsToggle.click();
  await expect(contacts.locator('td[rowspan="2"]')).toHaveText('Western');
  await view.click();
  await page.getByRole('option', { name: 'Grid', exact: true }).click();
  await contacts.getByRole('searchbox').fill('Eastern');
  await expect(contacts.getByText('Eastern', { exact: true })).toBeVisible();
  await expect(contacts.locator('td[rowspan]')).toHaveCount(0);
  await contacts.getByRole('searchbox').clear();
  await capture('merged-wide', contacts);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.uiPalette = 'atlas-navy';
    document.documentElement.style.setProperty('--ui-scale', '1.3');
  });
  await capture('merged-phone', contacts);
  await editTable(page);
  await mergeTrigger.click();
  await capture('merge-phone-cells', mergeDialog);
  assert.ok(await mergeDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await mergeDialog.getByRole('tab', { name: 'Group headers' }).click();
  await mergeDialog.getByRole('combobox', { name: 'First column' }).click();
  await capture('merge-phone-options', page.getByRole('listbox'));
  await page.keyboard.press('Escape');
  await expect(mergeDialog.getByRole('combobox', { name: 'First column' })).toBeFocused();
  await capture('merge-phone-headers', mergeDialog);
  await click(mergeDialog, 'Split cells');
  await mergeDialog.getByRole('tab', { name: 'Data cells' }).click();
  await mergeDialog.getByRole('button', { name: 'Split cells' }).first().click();
  await click(mergeDialog, 'Done');
  await expect(contacts.getByText('Eastern', { exact: true })).toBeVisible();
  await expect(columnGroup).toHaveCount(0);
  await click(tableBar(), 'Undo');
  await expect(contacts.locator('td[rowspan="2"]')).toHaveText('Western');
  await click(tableBar(), 'Cancel');
  await page.evaluate(() => document.documentElement.style.removeProperty('--ui-scale'));
  await page.setViewportSize({ width: 1280, height: 860 });
  const translated = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 820 } });
  const translatedPage = await translated.newPage();
  await translatedPage.goto(page.url());
  await translatedPage.evaluate(() => document.documentElement.style.setProperty('--ui-scale', '1.3'));
  await click(translatedPage.locator('.st-end-actions'), 'Editar tabla');
  await click(translatedPage.locator('.xt'), 'Combinar celdas');
  const translatedDialog = translatedPage.getByRole('dialog', { name: 'Combinar celdas' });
  await translatedDialog.getByRole('tab', { name: 'Agrupar encabezados' }).click();
  assert.ok(await translatedDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await capture('merge-phone-spanish', translatedDialog);
  await translated.close();
  await page.goto(origin + '/docs/viewers/data');
  await page.getByText('sales.csv', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Smart Table', exact: true }).first().click();
  const csv = page.locator('.xt').first();
  await editTable(page);
  await csv.getByText('Latte', { exact: true }).first().dblclick();
  const input = csv.getByLabel('drink', { exact: true });
  await input.fill('Flat white');
  await input.press('Enter');
  await csv.getByText('Flat white', { exact: true }).waitFor();
  await click(tableBar(), 'Save');
  await tableBar().getByRole('button', { name: 'Edit table' }).waitFor();
  assert.match(
    await fs.readFile(path.join(root, 'uploads/cafe0001-0000-4000-8000-000000000006.csv'), 'utf8'),
    /Friday,Flat white,6,24/,
  );
  console.log('Smart Table UI passed');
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
