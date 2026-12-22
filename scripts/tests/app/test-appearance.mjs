import {browserOptions} from '../helpers/browser.mjs';
import '../helpers/environment.mjs';
import {appRequire, appRoot, repoRoot} from '../../dependencies.mjs';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {initEmptyLibrary} from '../../../app/src/library/index.mjs';
import {seedDemo} from '../../setup/seed-demo.mjs';

const {chromium} = appRequire('@playwright/test');

const root = await mkdtemp(path.join(os.tmpdir(), 'atlas-appearance-'));
const port = Number(process.env.TEST_PORT || 3261);
const origin = `http://127.0.0.1:${port}`;
const projA = path.join(root, 'proj-a');
const projB = path.join(root, 'proj-b');
const projC = path.join(root, 'proj-c');

await seedDemo(projA);
await initEmptyLibrary(projB);
await initEmptyLibrary(projC);
const dbC = JSON.parse(await readFile(path.join(projC, 'db.json'), 'utf8'));
dbC.settings.theme = 'light';
await writeFile(path.join(projC, 'db.json'), JSON.stringify(dbC, null, 2));

const env = {
  ...process.env,
  DATA_DIR: '',
  ATLAS_LIBRARY_MODE: 'manager',
  ATLAS_DIST_DIR: process.env.ATLAS_DIST_DIR || '.next',
  ATLAS_DOCS_REGISTRY_DIR: path.join(root, 'registry'),
  ATLAS_DOCS_LIBRARIES_DIR: path.join(root, 'libraries'),
  ATLAS_DOCS_ALLOWED_ROOTS: root,
  ATLAS_DOCS_NO_UPDATE_CHECK: '1',
  ATLAS_LOCAL_DESKTOP: '1',
};

let child;
let browser;
let logs = '';

function launch() {
  child = spawn(
    process.execPath,
    [path.join(repoRoot, 'scripts/setup/source-start.mjs'), 'start', '--port', String(port)],
    {cwd: appRoot, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true},
  );
  child.stdout.on('data', b => {
    logs = (logs + b).slice(-16000);
  });
  child.stderr.on('data', b => {
    logs = (logs + b).slice(-16000);
  });
}

async function waitReady() {
  for (let i = 0; i < 180; i++) {
    if (child.exitCode !== null) throw Error('Server exited: ' + logs);
    try {
      if ((await fetch(origin + '/api/libraries/ready')).ok) return;
    } catch {}
    await delay(250);
  }
  throw Error('Timed out waiting for server: ' + logs);
}

async function stopServer() {
  if (!child || child.exitCode !== null) return;
  const ended = new Promise(resolve => child.once('exit', resolve));
  child.send('atlas:stop');
  await ended;
}

async function waitSession(predicate) {
  for (let i = 0; i < 120; i++) {
    try {
      const resp = await fetch(origin + '/api/libraries/session', {cache: 'no-store'});
      if (resp.ok) {
        const s = await resp.json();
        if (predicate(s)) {
          const r = await fetch(origin + '/api/libraries/ready', {cache: 'no-store'});
          if (r.ok && (await r.json()).ok) return s;
        }
      }
    } catch {}
    await delay(250);
  }
  throw Error('Timed out waiting for session switch: ' + logs);
}

async function openProject(projectPath) {
  const session = await (await fetch(origin + '/api/libraries/session')).json();
  const resp = await fetch(origin + '/api/libraries/open', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Atlas-Library-Api': '1',
      'X-Atlas-Runtime': session.runtimeId,
      'X-Atlas-Library': session.libraryId,
    },
    body: JSON.stringify({path: projectPath}),
  });
  assert.equal(resp.status, 202, await resp.clone().text());
  return waitSession(s => s.libraryRoot && s.libraryRoot.toLowerCase() === projectPath.toLowerCase() && s.runtimeId !== session.runtimeId);
}

function contrastScript() {
  function parseRgb(str) {
    const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  function lum([r, g, b]) {
    const [lr, lg, lb] = [r, g, b].map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  }
  function ratio(fg, bg) {
    const l1 = lum(fg), l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function resolveColor(token) {
    const el = document.createElement('span');
    el.style.color = `var(${token})`;
    document.body.append(el);
    const rgb = parseRgb(getComputedStyle(el).color);
    el.remove();
    return rgb;
  }
  const pairs = [
    ['--ink', '--bg'],
    ['--ink', '--surface'],
    ['--ink', '--soft'],
    ['--ink', '--hover'],
    ['--ink', '--accentsoft'],
    ['--body', '--bg'],
    ['--body', '--surface'],
    ['--body', '--soft'],
    ['--muted', '--bg'],
    ['--muted', '--surface'],
    ['--muted', '--soft'],
    ['--muted', '--hover'],
    ['--accent', '--bg'],
    ['--accent', '--surface'],
    ['--accent', '--accentsoft'],
    ['--accent-ink', '--accent'],
    ['--danger', '--surface'],
    ['--danger', '--danger-soft'],
    ['--danger-ink', '--danger'],
    ['--warn', '--surface'],
    ['--success', '--surface'],
    ['--success', '--success-soft'],
  ];
  const results = [];
  for (const [fg, bg] of pairs) {
    const c1 = resolveColor(fg);
    const c2 = resolveColor(bg);
    if (!c1 || !c2) throw Error(`Missing color for ${fg} / ${bg}`);
    results.push({pair: `${fg} on ${bg}`, ratio: Number(ratio(c1, c2).toFixed(2))});
  }
  return results;
}

try {
  launch();
  await waitReady();
  browser = await chromium.launch({...browserOptions});
  const errors = [];

  // 1. Brand-new user default + OS switching + zero flash
  {
    const ctx = await browser.newContext({viewport: {width: 1280, height: 720}, colorScheme: 'light'});
    await ctx.addCookies([{name: 'atlas-locale', value: 'vi', url: origin}]);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('default: ' + e.message));

    await page.goto(origin + '/projects', {waitUntil: 'domcontentloaded'});
    const initial = await page.evaluate(() => ({
      size: document.documentElement.dataset.uiSize,
      mode: document.documentElement.dataset.uiMode,
      palette: document.documentElement.dataset.uiPalette,
      dark: document.documentElement.classList.contains('dark'),
    }));
    assert.deepEqual(initial, {size: 'standard', mode: 'system', palette: 'atlas-light', dark: false});
    const readScale = () => page.evaluate(() =>
      Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')));
    assert.equal(await readScale(), 0.88);

    // Live OS switch light -> dark -> light
    await page.emulateMedia({colorScheme: 'dark'});
    await page.waitForFunction(() => document.documentElement.dataset.uiPalette === 'graphite' && document.documentElement.classList.contains('dark'));

    // Reload while OS is dark: verify head script sets dark before hydration/first paint
    await page.reload({waitUntil: 'domcontentloaded'});
    const afterReloadDark = await page.evaluate(() => ({
      palette: document.documentElement.dataset.uiPalette,
      dark: document.documentElement.classList.contains('dark'),
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    assert.equal(afterReloadDark.palette, 'graphite');
    assert.equal(afterReloadDark.dark, true);
    assert.equal(afterReloadDark.bg, 'rgb(29, 30, 32)');

    await page.emulateMedia({colorScheme: 'light'});
    await page.waitForFunction(() => document.documentElement.dataset.uiPalette === 'atlas-light' && !document.documentElement.classList.contains('dark'));
    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    const dialog = page.getByRole('dialog', {name: 'Giao diện'});
    if (process.env.APPEARANCE_SCREENSHOTS) {
      await dialog.screenshot({path: 'test-results/appearance-default.png', animations: 'disabled'});
    }
    for (const [label, scale] of [['Gọn 91%', 0.8], ['Chuẩn 100%', 0.88], ['Lớn 114%', 1], ['Rất lớn 127%', 1.12]]) {
      const option = dialog.getByRole('button', {name: label, exact: true});
      await option.press('Space');
      assert.equal(await option.getAttribute('aria-pressed'), 'true');
      assert.equal(await readScale(), scale);
    }
    await dialog.getByRole('button', {name: 'Xong', exact: true}).click();
    await page.reload({waitUntil: 'domcontentloaded'});
    assert.equal(await readScale(), 1.12);
    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    await dialog.getByRole('button', {name: 'Đặt lại', exact: true}).click();
    assert.equal(await readScale(), 0.88);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await ctx.close();
  }

  // 2. Legacy localStorage migration
  {
    const ctx = await browser.newContext({viewport: {width: 1280, height: 720}, colorScheme: 'light'});
    await ctx.addCookies([{name: 'atlas-locale', value: 'vi', url: origin}]);
    const page = await ctx.newPage();
    await page.goto(origin + '/projects', {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('atlas-ui-theme', 'dark');
    });
    await page.reload({waitUntil: 'domcontentloaded'});
    const legDark = await page.evaluate(() => ({
      size: document.documentElement.dataset.uiSize,
      mode: document.documentElement.dataset.uiMode,
      palette: document.documentElement.dataset.uiPalette,
    }));
    assert.deepEqual(legDark, {size: 'standard', mode: 'dark', palette: 'atlas-navy'});

    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('atlas-projects-theme', 'light');
    });
    await page.reload({waitUntil: 'domcontentloaded'});
    const legLight = await page.evaluate(() => ({
      size: document.documentElement.dataset.uiSize,
      mode: document.documentElement.dataset.uiMode,
      palette: document.documentElement.dataset.uiPalette,
    }));
    assert.deepEqual(legLight, {size: 'standard', mode: 'light', palette: 'atlas-light'});
    await ctx.close();
  }

  // 3. Projects -> Workspace -> Help -> Reload -> Switch Project consistency + WCAG contrast + Scales
  const sessionA = await openProject(projA);
  assert.ok(sessionA.libraryRoot);

  {
    const ctx = await browser.newContext({viewport: {width: 1280, height: 720}, colorScheme: 'light'});
    await ctx.addCookies([{name: 'atlas-locale', value: 'vi', url: origin}]);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('main: ' + e.message));

    await page.goto(origin + '/projects', {waitUntil: 'networkidle'});
    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    const dlg = page.getByRole('dialog', {name: 'Giao diện'});
    await dlg.waitFor();

    // Check sections & preview snippets
    await dlg.getByRole('heading', {name: 'Kích cỡ'}).waitFor();
    await dlg.getByRole('heading', {name: 'Màu sắc'}).waitFor();
    await dlg.getByText('Hàng đang chọn').first().waitFor();
    await dlg.getByText('Liên kết').first().waitFor();

    // Test keyboard focus inside dialog
    await page.keyboard.press('Tab');
    const focusStyle = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? getComputedStyle(el).outlineStyle : 'none';
    });
    assert.notEqual(focusStyle, 'none', 'Focused control must have visible outline');

    // Switch to Large + Dark + Nâu đêm
    await dlg.getByRole('button', {name: /Lớn 114%/}).click();
    await dlg.getByRole('radio', {name: 'Tối', exact: true}).click();
    await dlg.getByRole('button', {name: /Nâu đêm/}).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiSize), 'large');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiPalette), 'warm-dark');
    await dlg.getByRole('button', {name: 'Xong', exact: true}).click();

    // Navigate to Workspace and check consistency
    await page.goto(origin + '/workspace', {waitUntil: 'networkidle'});
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiSize), 'large');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiPalette), 'warm-dark');

    // Navigate to Help and check consistency + open same dialog
    await page.goto(origin + '/help', {waitUntil: 'networkidle'});
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiSize), 'large');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiPalette), 'warm-dark');
    await page.getByRole('button', {name: 'Giao diện'}).click();
    await page.getByRole('dialog', {name: 'Giao diện'}).getByRole('button', {name: 'Xong', exact: true}).click();

    // Navigate to doc in Workspace and test System mode with separate light & dark palette choices + live OS toggle
    await page.goto(origin + '/docs/operations/order-flow', {waitUntil: 'networkidle'});
    await page.locator('.diagram svg').first().waitFor();

    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    const sysDlg = page.getByRole('dialog', {name: 'Giao diện'});
    await sysDlg.getByRole('radio', {name: 'Theo hệ thống', exact: true}).click();
    await sysDlg.getByRole('button', {name: /Giấy ngà/}).click();
    await sysDlg.getByRole('button', {name: /Nâu đêm/}).click();
    await sysDlg.getByRole('button', {name: 'Xong', exact: true}).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiPalette), 'ivory');
    await page.emulateMedia({colorScheme: 'dark'});
    await page.waitForFunction(() => document.documentElement.dataset.uiPalette === 'warm-dark');
    await page.emulateMedia({colorScheme: 'light'});
    await page.waitForFunction(() => document.documentElement.dataset.uiPalette === 'ivory');

    // Audit WCAG contrast >= 4.5:1 for ALL 5 palettes in Workspace

    const paletteChecks = [
      {mode: 'Sáng', name: /Atlas Sáng/, id: 'atlas-light'},
      {mode: 'Sáng', name: /Giấy ngà/, id: 'ivory'},
      {mode: 'Tối', name: /Atlas Xanh than/, id: 'atlas-navy'},
      {mode: 'Tối', name: /Than chì/, id: 'graphite'},
      {mode: 'Tối', name: /Nâu đêm/, id: 'warm-dark'},
    ];
    for (const p of paletteChecks) {
      await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
      await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
      const d = page.getByRole('dialog', {name: 'Giao diện'});
      await d.getByRole('radio', {name: p.mode, exact: true}).click();
      await d.getByRole('button', {name: p.name}).click();
      await d.getByRole('button', {name: 'Xong', exact: true}).click();
      assert.equal(await page.evaluate(() => document.documentElement.dataset.uiPalette), p.id);
      const contrast = await page.evaluate(contrastScript);
      const fails = contrast.filter(c => c.ratio < 4.5);
      assert.equal(fails.length, 0, `Palette ${p.id} contrast < 4.5: ${JSON.stringify(fails)}`);
    }

    // Compare Compact (91%) vs Extra large (127%) on folder tree, reader, table, Mermaid, and image
    await page.goto(origin + '/docs/menu/latte', {waitUntil: 'networkidle'});
    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    let ap = page.getByRole('dialog', {name: 'Giao diện'});
    await ap.getByRole('button', {name: /Gọn 91%/}).click();
    await ap.getByRole('button', {name: 'Xong', exact: true}).click();

    const compactMetrics = await page.evaluate(() => {
      const tree = document.querySelector('.tree-scroll');
      const node = document.querySelector('.folder-node');
      const body = document.querySelector('.markdown-body');
      const btn = document.querySelector('.breadcrumbs .btn');
      const img = document.querySelector('.markdown-body img');
      const iconBtns = [...document.querySelectorAll('button')].filter(b => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && b.querySelector('svg') && !b.textContent.trim();
      });
      const smallHits = iconBtns
        .map(b => {
          const r = b.getBoundingClientRect();
          return {label: b.getAttribute('aria-label') || b.className, w: Number(r.width.toFixed(1)), h: Number(r.height.toFixed(1))};
        })
        .filter(x => x.w < 24 || x.h < 24);
      const minHit = Math.min(...iconBtns.map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)));
      return {
        nodeH: node.getBoundingClientRect().height,
        fitRows: Math.floor(tree.clientHeight / node.getBoundingClientRect().height),
        readerFont: parseFloat(getComputedStyle(body).fontSize),
        btnH: btn.getBoundingClientRect().height,
        imgRatio: img ? Number((img.getBoundingClientRect().width / img.getBoundingClientRect().height).toFixed(3)) : null,
        imgNatRatio: img ? Number((img.naturalWidth / img.naturalHeight).toFixed(3)) : null,
        minHit: Number(minHit.toFixed(1)),
        smallHits,
      };
    });
    assert.equal(compactMetrics.smallHits.length, 0, `Compact icon hit targets < 24px: ${JSON.stringify(compactMetrics.smallHits)}`);
    assert.ok(compactMetrics.minHit >= 24, `Compact icon hit target must be >= 24px, got ${compactMetrics.minHit}`);
    if (compactMetrics.imgRatio && compactMetrics.imgNatRatio) {
      assert.ok(Math.abs(compactMetrics.imgRatio - compactMetrics.imgNatRatio) < 0.03, 'Image aspect ratio preserved in Compact');
    }

    // Switch to Extra large (127%)
    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    ap = page.getByRole('dialog', {name: 'Giao diện'});
    await ap.getByRole('button', {name: /Rất lớn 127%/}).click();
    // Verify dialog labels & buttons are readable and within viewport at 127%
    const dlgCheck = await page.evaluate(() => {
      const el = document.querySelector('[role="dialog"]');
      const done = [...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Xong');
      const r = done.getBoundingClientRect();
      return {
        overflowX: el.scrollWidth - el.clientWidth,
        doneInView: r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.height >= 30,
      };
    });
    assert.ok(dlgCheck.overflowX <= 1, 'Appearance dialog overflow at 127%: ' + dlgCheck.overflowX);
    assert.ok(dlgCheck.doneInView, 'Appearance Done button clickable in viewport at 127%');
    await ap.getByRole('button', {name: 'Xong', exact: true}).click();

    const xlargeMetrics = await page.evaluate(() => {
      const tree = document.querySelector('.tree-scroll');
      const node = document.querySelector('.folder-node');
      const body = document.querySelector('.markdown-body');
      const btn = document.querySelector('.breadcrumbs .btn');
      const img = document.querySelector('.markdown-body img');
      return {
        nodeH: node.getBoundingClientRect().height,
        fitRows: Math.floor(tree.clientHeight / node.getBoundingClientRect().height),
        readerFont: parseFloat(getComputedStyle(body).fontSize),
        btnH: btn.getBoundingClientRect().height,
        imgRatio: img ? Number((img.getBoundingClientRect().width / img.getBoundingClientRect().height).toFixed(3)) : null,
        imgNatRatio: img ? Number((img.naturalWidth / img.naturalHeight).toFixed(3)) : null,
      };
    });

    assert.ok(compactMetrics.fitRows > xlargeMetrics.fitRows, `Compact must fit more rows (${compactMetrics.fitRows}) than Extra large (${xlargeMetrics.fitRows})`);
    assert.ok(xlargeMetrics.readerFont > compactMetrics.readerFont, 'Reader font scales up');
    assert.ok(xlargeMetrics.btnH > compactMetrics.btnH, 'Button height scales up');
    if (xlargeMetrics.imgRatio && xlargeMetrics.imgNatRatio) {
      assert.ok(Math.abs(xlargeMetrics.imgRatio - xlargeMetrics.imgNatRatio) < 0.03, 'Image aspect ratio preserved in Extra large');
    }

    // Verify Mermaid ZoomLayer pan/zoom works independently at 127%
    await page.goto(origin + '/docs/operations/order-flow', {waitUntil: 'networkidle'});
    await page.locator('.diagram svg').first().waitFor();
    await page.getByRole('button', {name: 'Xem sơ đồ toàn màn hình'}).first().click();
    const zoomDlg = page.getByRole('dialog', {name: 'Phóng to'});
    await zoomDlg.waitFor();
    const initialZoom = await zoomDlg.locator('.zoom-bar output').textContent();
    await zoomDlg.getByRole('button', {name: 'Phóng lớn'}).click();
    const nextZoom = await zoomDlg.locator('.zoom-bar output').textContent();
    assert.notEqual(nextZoom, initialZoom, 'Diagram zoom works independently of UI scale');
    await page.keyboard.press('Escape');

    // Verify all major dialogs remain readable & clickable at Extra large (127%)
    for (const itemName of ['Dung lượng & dọn dẹp', 'Sao lưu & khôi phục', 'Phím tắt']) {
      await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
      await page.getByRole('menuitem', {name: itemName, exact: true}).click();
      const modal = page.getByRole('dialog', {name: itemName});
      await modal.waitFor();
      const box = await modal.evaluate(el => ({
        overflowX: el.scrollWidth - el.clientWidth,
        btns: [...el.querySelectorAll('.modal-actions button, .storage-footer button')].map(b => {
          const r = b.getBoundingClientRect();
          return {text: b.textContent.trim(), ok: r.width >= 24 && r.height >= 24 && r.right <= innerWidth + 1};
        }),
      }));
      assert.ok(box.overflowX <= 1, `${itemName} overflowX at 127%: ${box.overflowX}`);
      for (const b of box.btns) assert.ok(b.ok, `${itemName} button "${b.text}" clipped at 127%`);
      await page.keyboard.press('Escape');
    }

    // Verify Monaco editor scales font size between Compact and Extra large
    await page.route('https://cdn.jsdelivr.net/npm/monaco-editor*/**', async route => {
      const suffix = new URL(route.request().url()).pathname.split('/min/vs/')[1];
      if (!suffix || suffix.includes('..')) return route.abort();
      await route.fulfill({path: path.resolve('node_modules/monaco-editor/min/vs', suffix), headers: {'Access-Control-Allow-Origin': '*'}});
    });
    await page.goto(origin + '/docs/menu/latte', {waitUntil: 'networkidle'});
    await page.getByRole('button', {name: 'Sửa', exact: true}).click();
    await page.getByRole('radio', {name: 'Source', exact: true}).click();
    await page.locator('.monaco-editor .view-line').first().waitFor({timeout: 30000});
    const xlargeEditorFont = await page.locator('.monaco-editor .view-line').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(xlargeEditorFont >= 16, `Expected Monaco fontSize >= 16 at 127%, got ${xlargeEditorFont}`);
    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    await page.getByRole('dialog', {name: 'Giao diện'}).getByRole('button', {name: /Gọn 91%/}).click();
    await page.getByRole('dialog', {name: 'Giao diện'}).getByRole('button', {name: 'Xong', exact: true}).click();
    const compactEditorFont = await page.locator('.monaco-editor .view-line').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(compactEditorFont < xlargeEditorFont, `Monaco fontSize should shrink in Compact (${compactEditorFont} < ${xlargeEditorFont})`);
    // Restore Extra large for cross-project persistence check below
    await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
    await page.getByRole('dialog', {name: 'Giao diện'}).getByRole('button', {name: /Rất lớn 127%/}).click();
    await page.getByRole('dialog', {name: 'Giao diện'}).getByRole('button', {name: 'Xong', exact: true}).click();

    // Verify 200% zoom simulation (640x450 viewport at 127% scale) & 390x844 narrow viewport in Appearance dialog
    for (const vp of [{width: 640, height: 450}, {width: 390, height: 844}]) {
      await page.setViewportSize(vp);
      await page.getByRole('button', {name: 'Tiện ích', exact: true}).click();
      await page.getByRole('menuitem', {name: 'Giao diện', exact: true}).click();
      const d = page.getByRole('dialog', {name: 'Giao diện'});
      await d.waitFor();
      const narrowCheck = await page.evaluate(() => {
        const el = document.querySelector('[role="dialog"]');
        const done = [...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Xong');
        const r = done.getBoundingClientRect();
        return {
          pageOverflow: document.documentElement.scrollWidth - innerWidth,
          dlgOverflow: el.scrollWidth - el.clientWidth,
          doneVisible: r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1,
        };
      });
      assert.ok(narrowCheck.pageOverflow <= 1, `Page overflow at ${vp.width}x${vp.height}: ${narrowCheck.pageOverflow}`);
      assert.ok(narrowCheck.dlgOverflow <= 1, `Dialog overflow at ${vp.width}x${vp.height}: ${narrowCheck.dlgOverflow}`);
      assert.ok(narrowCheck.doneVisible, `Done button reachable at ${vp.width}x${vp.height}`);
      if (process.env.APPEARANCE_SCREENSHOTS && vp.width === 390) {
        await d.screenshot({path: 'test-results/appearance-mobile.png', animations: 'disabled'});
      }
      await d.getByRole('button', {name: 'Xong', exact: true}).click();
    }

    // Switch to proj-b (whose db.json has settings.theme: 'system') and verify personal preference persists
    await openProject(projB);
    await page.setViewportSize({width: 1280, height: 720});
    await page.goto(origin + '/workspace', {waitUntil: 'networkidle'});
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiSize), 'xlarge');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiPalette), 'warm-dark');

    await ctx.close();
  }

  // 4. Legacy db.json settings.theme ('light') preserved for users without localStorage
  await openProject(projC);
  {
    const ctx = await browser.newContext({viewport: {width: 1280, height: 720}, colorScheme: 'dark'});
    await ctx.addCookies([{name: 'atlas-locale', value: 'vi', url: origin}]);
    const page = await ctx.newPage();
    await page.goto(origin + '/workspace', {waitUntil: 'networkidle'});
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiMode), 'light');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.uiPalette), 'atlas-light');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), false);
    await ctx.close();
  }

  assert.equal(errors.length, 0, 'Browser errors: ' + errors.join('\n'));
  console.log('PASS: Appearance comprehensive verification on temporary libraries');
} finally {
  await browser?.close();
  await stopServer();
  await rm(root, {recursive: true, force: true});
}
