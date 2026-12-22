import '../helpers/environment.mjs';
import { browserOptions } from '../helpers/browser.mjs';
import { appRequire } from '../../dependencies.mjs';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { emptyDatabase } from '../../../app/src/library/schema.mjs';
import * as vault from '../../../app/src/library/vault.mjs';
const { chromium } = appRequire('@playwright/test');
const root = await fs.mkdtemp(path.join(tmpdir(), 'atlas-secret-ui-'));
const backups = await fs.mkdtemp(path.join(tmpdir(), 'atlas-secret-copies-'));
process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = backups;
process.env.ATLAS_DOCS_REGISTRY_DIR = path.join(backups, 'registry');
const port = process.env.VAULT_TEST_PORT || '3159';
const origin = 'http://127.0.0.1:' + port;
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
    '# Vault test\n\n| Open | Description |\n| --- | --- |\n| [[secret:demo]] | Demo login |\n| [[secret:demo]] | Shared reference |\n\n```html\n<p>[[secret:demo]]</p>\n```\n',
  );
  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', port],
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
  await page.getByLabel('Repeat password', { exact: true }).fill(pass);
  await page.route('**/api/secrets', async route => {
    if (route.request().postDataJSON().op !== 'init') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), backupFailed: true, backupAccessDenied: true } });
  });
  await button('Create vault').click();
  await page.waitForURL('**/secrets');
  const manager = page.locator('.vault-page');
  await manager.getByText('No entries yet').waitFor();
  const capture = async (name) => {
    if (process.env.VAULT_SCREENSHOTS)
      await page.screenshot({ animations: 'disabled', path: 'test-results/vault-' + name + '.png' });
  };
  await page.unroute('**/api/secrets');
  const denied = manager.getByRole('alert').filter({ hasText: 'Check write permissions' });
  await denied.waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(narrow => {
      document.documentElement.style.setProperty('--ui-scale', narrow ? '1.3' : '1');
      if (narrow) document.documentElement.dataset.uiPalette = 'atlas-navy';
    }, width === 390);
    assert.ok(await denied.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
    await capture('denied-' + width);
  }
  await page.evaluate(() => {
    document.documentElement.style.removeProperty('--ui-scale');
    delete document.documentElement.dataset.uiPalette;
  });
  await page.setViewportSize({width:1280,height:720});
  await button('Vault options').click();
  await page.getByRole('menuitem', { name: 'Export encrypted vault' }).waitFor();
  await page.getByRole('menuitem', { name: 'Change master password' }).click();
  await page.getByLabel('Current password', { exact: true }).waitFor();
  await button('Cancel').click();
  const sample = '  sample-value\n\n  {"example":true}\n';
  const editor = page.locator('.modal.atlas-vault');
  await button('Add entry').click();
  await editor.getByLabel('Key', { exact: true }).fill('First login');
  assert.equal(await editor.locator('textarea').count(), 1);
  assert.equal(await editor.getByRole('combobox').count(), 0);
  await editor.getByRole('textbox', { name: 'Value', exact: true }).fill(sample);
  await editor.getByLabel('Tags', { exact: true }).fill('demo, web');
  await capture('editor');
  await button('Save').click();
  await page.getByText('First login', { exact: true }).waitFor();
  assert.equal(await denied.count(), 0);
  let session = await vault.unlock(root, pass);
  const [item] = await vault.list(root, session);
  assert.equal(item.key, 'First login');
  assert.ok(!('value' in item));
  assert.equal((await vault.get(root, session, item.id)).value, sample);
  await vault.save(root, session, {
    id: 'demo',
    key: 'Second login',
    category: 'Operations',
    tags: 'demo, ' + Array.from({ length: 35 }, (_, i) => 'tag' + i).join(','),
    value: 'isolated-test',
  });
  await page.getByText('Second login', { exact: true }).waitFor();
  const cli = (token, args, input) => execFileSync(process.execPath,
    [path.resolve('src/cli/atlas-docs.mjs'), 'secret', ...args], {
      cwd: backups, env:{...process.env, ATLAS_TOKEN:token}, input, encoding:'utf8',
      windowsHide:true, stdio:['pipe','pipe','pipe']
    });
  assert.equal(await button('Access Tokens').count(), 0);
  await button('Vault options').press('Enter');
  await page.getByRole('menuitem', { name: 'Access Tokens' }).press('Enter');
  const tokens = page.locator('.vault-tokens');
  await page.getByRole('heading',{level:1,name:'Access Tokens'}).waitFor();
  assert.equal(await page.getByRole('dialog').count(),0);
  const create = button('Create token');
  await create.waitFor();
  assert.ok(await create.isDisabled());
  await tokens.getByLabel('Token name').fill('Reader');
  await tokens.getByRole('combobox',{name:'Expires in'}).press('Space');
  await page.getByRole('option',{name:'Custom'}).press('Enter');
  await tokens.locator('input[type=datetime-local]').fill('2001-01-01T00:00');
  assert.ok(await create.isDisabled());
  await tokens.getByRole('combobox',{name:'Expires in'}).click();
  await page.getByRole('option',{name:'30 days'}).click();
  await capture('tokens');
  await create.press('Enter');
  const field = tokens.getByLabel('ATLAS_TOKEN',{exact:true});
  const reader = await field.inputValue();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async value => { window.copiedToken = value; }
    } });
  });
  await tokens.getByRole('button',{name:'Copy',exact:true}).click();
  await tokens.getByText('Copied to clipboard').waitFor();
  assert.ok(await page.evaluate(() => {
    const ok = window.copiedToken === document.querySelector('input[aria-label="ATLAS_TOKEN"]').value;
    delete window.copiedToken;
    delete navigator.clipboard;
    return ok;
  }));
  assert.equal(cli(reader,['get','demo']), 'isolated-test');
  assert.throws(() => cli(reader,['delete','demo']), e => e.status === 4);
  assert.throws(() => cli(reader,['status','--project',backups]), e => e.status === 4);
  await button('Done').click();
  await tokens.getByRole('rowheader',{name:'Reader'}).waitFor();
  assert.equal(await tokens.getByRole('columnheader').count(),4);
  const controls = await tokens.locator('.token-fields input, .token-fields [role=combobox]').evaluateAll(
    elements => elements.map(el => Math.round(el.getBoundingClientRect().top)));
  assert.equal(controls.length,3);
  assert.equal(new Set(controls).size,1);
  await capture('tokens-table');
  await button('All entries').click();
  await button('Vault options').click();
  await page.getByRole('menuitem',{name:'Access Tokens'}).click();
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.style.setProperty('--ui-scale','1.3');
  });
  await tokens.getByLabel('Token name').fill('Writer');
  await tokens.getByRole('combobox',{name:'Permissions'}).click();
  await page.getByRole('option',{name:'Full access'}).click();
  assert.ok(await tokens.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  await capture('tokens-mobile');
  await create.click();
  const writer = await field.inputValue();
  await button('Done').click();
  await tokens.getByText('Writer',{exact:true}).waitFor();
  assert.equal(await field.count(),0);
  await tokens.locator('.token-table-wrap').scrollIntoViewIfNeeded();
  await capture('tokens-table-mobile');
  await tokens.locator('.resource-search input').fill('wri');
  assert.equal(await tokens.getByText('Reader',{exact:true}).count(),0);
  await button('Clear search').click();
  await tokens.getByText('Reader',{exact:true}).waitFor();
  const add = JSON.parse(cli(writer,['add','--stdin','--json'],JSON.stringify({key:'Extra',value:'one'})));
  const id = add.data.id;
  const {revision} = JSON.parse(cli(writer,['list','--json'])).data.find(r => r.id === id);
  cli(writer,['edit',id,'--stdin'],JSON.stringify({revision,value:'two'}));
  assert.equal(cli(reader,['get',id]),'two');
  cli(reader,['run','--env','TEST_VALUE='+id,'--',process.execPath,'-e',
    "if(process.env.TEST_VALUE!=='two'||process.env.ATLAS_TOKEN)process.exit(1)"]);
  cli(writer,['delete',id,'--non-interactive']);
  const localized = await browser.newPage({ locale:'es-ES', viewport:{width:390,height:844} });
  localized.setDefaultTimeout(10000);
  await localized.context().addCookies([{ name:'atlas-locale', value:'es', url:origin }]);
  await localized.goto(origin + '/secrets', { waitUntil:'domcontentloaded' });
  await localized.getByLabel('Contraseña maestra',{exact:true}).fill(pass);
  await localized.getByRole('button',{name:'Desbloquear',exact:true}).click();
  await localized.evaluate(() => { document.documentElement.dataset.uiSize='xlarge'; });
  await localized.getByRole('button',{name:'Opciones de la bóveda'}).click();
  if (process.env.VAULT_SCREENSHOTS) await localized.screenshot({animations:'disabled',path:'test-results/vault-options-es.png'});
  await localized.getByRole('menuitem',{name:'Tokens de acceso'}).click();
  await localized.getByText('Reader',{exact:true}).waitFor();
  assert.ok(await localized.locator('.vault-tokens').evaluate(e => e.scrollWidth <= e.clientWidth+1));
  if (process.env.VAULT_SCREENSHOTS) await localized.screenshot({path:'test-results/vault-tokens-es.png'});
  await localized.close();
  await tokens.getByRole('row').filter({hasText:'Reader'}).getByRole('button',{name:'Revoke'}).click();
  await page.locator('.ui-confirm').getByRole('button',{name:'Revoke'}).click();
  await tokens.getByText('Reader',{exact:true}).waitFor({state:'hidden'});
  assert.throws(() => cli(reader,['list']), e => e.status === 4);
  assert.equal(cli(writer,['get','demo']), 'isolated-test');
  await page.keyboard.press('Escape');
  await appRequire('@playwright/test').expect(button('Vault options')).toBeFocused();
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.style.removeProperty('--ui-scale');
  });
  await page.setViewportSize({width:1280,height:720});
  await manager.getByRole('textbox', { name: 'Search' }).fill('Second');
  assert.equal(await manager.locator('article').count(), 1);
  await manager.getByRole('button', { name: 'Clear search' }).click();
  await manager.getByText('First login').click();
  await page.locator('.modal.atlas-vault header').getByText('First login').waitFor();
  assert.equal(await page.getByText('sample-value').count(), 0);
  assert.equal(await editor.locator('footer').count(), 0);
  await capture('detail');
  await button('Entry actions').click();
  const menuItem = (name) => page.getByRole('menuitem', { name, exact: true });
  await menuItem('Copy reference').waitFor();
  await menuItem('Lock').waitFor();
  await menuItem('Delete').click();
  await page.locator('.ui-confirm').getByRole('button', { name: 'Cancel' }).click();
  await button('Entry actions').click();
  await menuItem('Edit').click();
  await editor.getByLabel('Key', { exact: true }).waitFor();
  await button('Cancel').click();
  await manager.getByText('First login').click();
  await button('Reveal').click();
  assert.equal(await editor.locator('code').textContent(), sample);
  await page.keyboard.press('Escape');
  const card = manager.locator('article').filter({ hasText: 'First login' });
  await card.getByRole('button', { name: 'Edit' }).click();
  assert.equal(await editor.getByRole('textbox', { name: 'Value', exact: true }).inputValue(), sample);
  await editor.getByLabel('Category', { exact: true }).fill('Testing / QA');
  await button('Save').click();
  await card.getByText('Testing / QA').waitFor();
  await capture('cards');
  const summary = manager.locator('.resource-summary');
  assert.match(await summary.innerText(), /All entries 2/);
  await button('Filters').click();
  const filters = page.getByRole('dialog', { name: 'Filters', exact: true });
  const tagSearch = filters.getByRole('combobox', { name: 'Tags' });
  const categorySearch = filters.getByRole('combobox', { name: 'Category' });
  await tagSearch.fill('tag34');
  assert.equal(await filters.getByRole('listbox', { name: 'Tags' }).getByRole('option').count(), 1);
  await tagSearch.fill('dem');
  await tagSearch.press('ArrowDown');
  await tagSearch.press('Enter');
  await tagSearch.fill('we');
  await filters.getByRole('option', { name: 'web', exact: true }).click();
  assert.equal(await manager.locator('article').count(), 2);
  await categorySearch.fill('oper');
  await categorySearch.press('Enter');
  assert.equal(await manager.locator('article').count(), 2);
  await categorySearch.fill('test');
  await categorySearch.press('Enter');
  await tagSearch.fill('');
  await capture('filters');
  assert.ok(await filters.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
  await filters.getByRole('button', { name: 'Done' }).click();
  await manager.getByText('3', { exact: true }).waitFor();
  assert.equal(await manager.locator('article').count(), 1);
  const reopen = manager.locator('.resource-filter-trigger');
  await reopen.click();
  await filters.getByRole('button', { name: 'Clear filters' }).click();
  assert.equal(await manager.locator('article').count(), 1);
  await button('Close filters').click();
  await reopen.click();
  await filters.getByRole('button', { name: 'Done' }).click();
  assert.equal(await manager.locator('article').count(), 1);
  await button('Remove Tags web').click();
  await button('Clear filters').click();
  assert.equal(await manager.locator('article').count(), 2);
  await manager.getByRole('combobox', { name: 'Sort by key' }).click();
  await page.getByRole('option', { name: 'Z–A' }).click();
  assert.match(await manager.locator('article').first().innerText(), /Second login/);
  const updated = await vault.get(root, session, item.id);
  assert.equal(updated.category, 'Testing / QA');
  assert.equal(updated.value, sample);
  assert.equal(
    (await fs.readdir(path.join(root, '.atlas-vault'), { withFileTypes: true })).some((entry) =>
      entry.isDirectory(),
    ),
    false,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Add entry').click();
  await editor.getByLabel('Key', { exact: true }).fill('Temporary');
  await editor.getByRole('textbox', { name: 'Value', exact: true }).fill('Temporary value');
  await capture('mobile');
  assert.ok(await editor.locator('header').evaluate((el) => el.offsetHeight < 75));
  assert.ok(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await button('Save').click();
  const temporary = manager.locator('article').filter({ hasText: 'Temporary' });
  await temporary.getByRole('button', { name: 'Delete' }).click();
  await page.locator('.ui-confirm .danger').click();
  await temporary.waitFor({ state: 'detached' });
  assert.ok(await manager.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1280, height: 720 });
  await button('Add entry').click();
  await editor.getByLabel('Key', { exact: true }).fill('Binary');
  await editor.getByRole('radio', { name: 'File', exact: true }).click();
  assert.deepEqual(await editor.evaluate(el => [el.offsetWidth, getComputedStyle(el).padding,
    getComputedStyle(el.querySelector('.utility-header h2')).fontSize]), [669, '21.12px', '17.6px']);
  await capture('file-empty');
  const zone = editor.locator('.ui-file-picker');
  const choose = zone.getByRole('button', { name: /Choose file/ });
  assert.ok(await button('Save').isDisabled());
  const picker = editor.locator('input[type=file]');
  const binary = { name: 'sample.pfx', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 255, 10, 128]) };
  assert.ok(await picker.isHidden());
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), choose.press('Enter')]);
  await chooser.setFiles({ ...binary, buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
  assert.ok(await button('Save').isDisabled());
  await editor.getByRole('alert').filter({ hasText: 'Choose a file up to 10 MB.' }).waitFor();
  await zone.getByRole('button', { name: 'Remove' }).click();
  await choose.waitFor();
  assert.equal(await editor.getByRole('alert').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await picker.setInputFiles({ ...binary, name: 'long'.repeat(42) + '.pfx' });
  assert.ok(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await zone.getByRole('button', { name: 'Remove' }).click();
  await capture('file-mobile');
  await page.setViewportSize({ width: 1280, height: 720 });
  await zone.evaluate((el) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array([0, 255, 10, 128])], 'sample.pfx'));
    for (const type of ['dragover', 'drop'])
      el.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
  });
  await zone.getByText(binary.name).waitFor();
  await zone.getByText('4 B').waitFor();
  await capture('file-selected');
  if (process.env.VAULT_SCREENSHOTS) {
    const palette = await page.evaluate(() => document.documentElement.dataset.uiPalette);
    await page.evaluate(() => { document.documentElement.dataset.uiPalette = 'atlas-navy'; });
    await capture('file-dark');
    await page.evaluate((value) => {
      if (value) document.documentElement.dataset.uiPalette = value;
      else delete document.documentElement.dataset.uiPalette;
    }, palette);
  }
  await button('Save').click();
  const binaryCard = manager.locator('article').filter({ hasText: 'Binary' });
  await binaryCard.getByText('Binary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), button('Download').click()]);
  assert.equal(download.suggestedFilename(), binary.name);
  assert.deepEqual(await fs.readFile(await download.path()), binary.buffer);
  await page.keyboard.press('Escape');
  const fileId = (await vault.list(root, session)).find(r => r.key === 'Binary').id;
  await binaryCard.getByRole('button', { name: 'Edit' }).click();
  await zone.getByText(binary.name).waitFor();
  await picker.setInputFiles({ ...binary, name: '.env', buffer: Buffer.from('replacement') });
  await zone.getByRole('button', { name: 'Remove' }).click();
  await zone.getByText(binary.name).waitFor();
  await picker.setInputFiles({ ...binary, name: '.env', buffer: Buffer.from('replacement') });
  await button('Save').click();
  await editor.waitFor({ state: 'detached' });
  const replaced = await vault.get(root, session, fileId);
  assert.equal(replaced.file.name, '.env');
  assert.equal(Buffer.from(replaced.value, 'base64').toString(), 'replacement');
  await fs.appendFile(path.join(root, 'docs', 'tests', 'secrets.md'),
    '\nOpen [[secret:' + fileId + ']] and choose **Reveal**. Hide the value again, then close the dialog.\n');
  await button('Vault options').click();
  await menuItem('Create recovery code').click();
  await page.getByLabel('Master password', { exact: true }).fill(pass);
  await button('Create recovery code').click();
  const recovery = page.getByLabel('Recovery code', { exact: true });
  const code = await recovery.inputValue();
  assert.equal(code.length, 43);
  await manager.getByRole('button', { name: 'Close', exact: true }).click();
  await button('Forgot password?').click();
  await button('Cancel').click();
  await button('Forgot password?').press('Enter');
  await capture('recover');
  await recovery.fill(code);
  await page.getByLabel('New password', { exact: true }).fill(pass + '2');
  await page.getByLabel('Repeat password', { exact: true }).fill(pass + '2');
  await button('Reset password').click();
  await button('Unlock').waitFor();
  session = await vault.unlock(root, pass + '2');
  await manager.getByLabel('Master password', { exact: true }).fill(pass + '2');
  await button('Unlock').click();
  await button('Lock').click();
  await button('Unlock').waitFor();
  await page.goto(origin + '/docs/tests/secrets', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.vaultScreens = [];
    const observer = new MutationObserver(() => {
      const dialog = document.querySelector('.modal.atlas-vault');
      if (!dialog) return;
      const screen = dialog.classList.contains('vault-unlock')
        ? 'unlock'
        : dialog.classList.contains('vault-detail')
          ? 'detail'
          : 'other';
      if (window.vaultScreens.at(-1) !== screen) window.vaultScreens.push(screen);
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  const reference = page.locator('table .vault-link').first();
  await reference.waitFor();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate((mobile) => {
      document.documentElement.dataset.uiSize = mobile ? 'xlarge' : 'standard';
      document.documentElement.dataset.uiPalette = mobile ? 'atlas-navy' : 'atlas-light';
    }, width === 390);
    assert.equal(await reference.getAttribute('aria-label'), 'Secret Manager');
    assert.ok(await reference.evaluate((el) =>
      el.offsetWidth === el.offsetHeight && el.offsetWidth <= 38 &&
      !el.querySelector('span').offsetWidth && el.closest('td').offsetWidth < 140));
    const table = page.locator('table').filter({ has: page.locator('.vault-link') }).first();
    const header = table.getByRole('button', { name: 'Open', exact: true });
    assert.ok(await header.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.firstChild);
      return range.getClientRects().length === 1;
    }));
    const inline = page.locator('p .vault-link').first();
    await inline.waitFor();
    assert.ok(await inline.evaluate((el) => {
      const link = getComputedStyle(el);
      const paragraph = getComputedStyle(el.closest('p'));
      return link.fontSize === paragraph.fontSize && link.lineHeight === paragraph.lineHeight &&
        link.borderTopWidth === '0px' && el.offsetHeight <= Math.ceil(parseFloat(paragraph.lineHeight));
    }));
    if (process.env.VAULT_SCREENSHOTS) {
      await inline.locator('..').screenshot({ path: 'test-results/vault-inline-' + width + '.png' });
      await table.screenshot({ animations: 'disabled', path: 'test-results/vault-reference-' + width + '.png' });
    }
  }
  await page.locator('p .vault-link span').first().waitFor();
  await reference.press('Shift+Tab');
  await page.keyboard.press('Tab');
  assert.ok(await reference.evaluate(el => document.activeElement === el));
  await page.getByRole('tooltip', { name: 'Secret Manager' }).waitFor();
  await reference.press('Enter');
  await button('Unlock').waitFor();
  const unlockWidth = await editor.evaluate((el) => el.offsetWidth);
  assert.equal(unlockWidth, 704);
  assert.ok(await editor.locator('input[type=password]').evaluate((el) => el === document.activeElement));
  const master = editor.getByLabel('Master password', { exact: true });
  await button('Forgot password?').click();
  await page.setViewportSize({ width: 390, height: 720 });
  await page.evaluate(() => {
    document.documentElement.dataset.uiSize = 'xlarge';
    document.documentElement.dataset.uiPalette = 'atlas-navy';
  });
  await editor.getByLabel('Recovery code', { exact: true }).waitFor();
  await capture('recover-dialog');
  assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth));
  await button('Cancel').click();
  await master.fill(pass + '2');
  await button('Reveal · Master password').press('Space');
  assert.equal(await master.getAttribute('type'), 'text');
  await button('Hide · Master password').click();
  assert.equal(await master.getAttribute('type'), 'password');
  await master.focus();
  await page.mouse.move(0, 0);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(mobile => {
      document.documentElement.dataset.uiSize = mobile ? 'xlarge' : 'standard';
      document.documentElement.dataset.uiPalette = mobile ? 'atlas-navy' : 'atlas-light';
    }, width === 390);
    await capture(width === 390 ? 'unlock-mobile' : 'unlock');
    assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.equal((await master.boundingBox()).height, (await button('Unlock').boundingBox()).height);
  }
  await button('Unlock').click();
  await button('Reveal').waitFor();
  assert.deepEqual(await page.evaluate(() => window.vaultScreens), ['unlock', 'other', 'unlock', 'detail']);
  assert.equal(await editor.evaluate((el) => el.offsetWidth), unlockWidth);
  const bounds = await editor.boundingBox();
  assert.ok(bounds.y + bounds.height / 2 < 350);
  await capture('detail-wide');
  assert.deepEqual(
    await editor.evaluate((el) => [el, el.parentElement].map((node) => getComputedStyle(node).animationName)),
    ['none', 'none'],
  );
  await button('Entry actions').click();
  await menuItem('All entries').waitFor();
  await capture('detail-menu');
  await page.keyboard.press('Escape');
  await button('Reveal').click();
  await page.getByText('isolated-test', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  const frame = page.frames().find((f) => f.parentFrame()?.parentFrame());
  assert.ok(frame, 'HTML frame');
  assert.ok(!(await frame.content()).includes('isolated-test'));
  await page.evaluate(() => {
    window.vaultScreens = [];
  });
  await (await frame.parentFrame().frameElement()).scrollIntoViewIfNeeded();
  await frame.getByRole('button', { name: /Secret/ }).click();
  await page.locator('.atlas-vault header').getByText('Second login', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.vaultScreens), ['detail']);
  await page.keyboard.press('Escape');
  const inlineReference = page.locator('p .vault-link').first();
  await inlineReference.hover();
  assert.equal(await inlineReference.locator('span').evaluate(el => getComputedStyle(el).textDecorationLine), 'underline');
  await inlineReference.click();
  await editor.getByText(/\.env/).waitFor();
  await button('Download').waitFor();
  await button('Entry actions').click();
  await menuItem('Delete').click();
  await page.locator('.ui-confirm .danger').click();
  await page.locator('.ui-confirm').waitFor({ state: 'detached' });
  assert.ok(!(await vault.list(root, session)).some(r => r.id === fileId));
  await editor.getByRole('button', { name: 'Add entry' }).waitFor();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor.waitFor({ state: 'hidden' });
  await page.locator('.breadcrumbs').getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('.mode-tabs').getByText('Source', { exact: true }).click();
  await button('Insert reference').click();
  await page.locator('.atlas-vault').getByText('First login', { exact: true }).click();
  await editor.getByRole('button', { name: 'Insert reference', exact: true }).click();
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/docs/'));
  await page.locator('#save-button').click();
  const response = await saved;
  assert.equal(response.status(), 200, await response.text());
  await appRequire('@playwright/test')
    .expect.poll(() => fs.readFile(path.join(root, 'docs', 'tests', 'secrets.md'), 'utf8'))
    .toContain('[[secret:' + item.id + ']]');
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
  await fs.rm(backups, { recursive: true, force: true, maxRetries: 4 });
}
