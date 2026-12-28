import '../helpers/environment.mjs';
import { appRequire } from '../../dependencies.mjs';
import { loadTs } from '../helpers/load-ts.mjs';
import { browserOptions } from '../helpers/browser.mjs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const { viewerFor } = await loadTs('src/lib/viewer-registry.ts');
assert.equal(viewerFor('map.json', '{"type":"FeatureCollection"}').engine, 'geo');
assert.equal(viewerFor('broken.json', '{').engine, 'tree');
assert.equal(
  viewerFor('plot.json', '{"$schema":"https://vega.github.io/schema/vega-lite/v6.json"}').engine,
  'vega',
);
const root = await mkdtemp(path.join(tmpdir(), 'atlas-viewer-test-'));
const port = Number(process.env.TEST_PORT || 3291),
  origin = 'http://127.0.0.1:' + port;
let server, browser;
try {
  const samples = {
    'db.json': JSON.stringify({application:'foreign test fixture'}),
    'cities.csv': ['City,Value', 'Paris,12', 'Lyon,1', ...Array.from({length: 50}, (_, i) => `City ${i+1},${i}`)].join('\n'),
    'map.geojson': '{"type":"Point","coordinates":[2,48]}',
    'chart.dot': 'digraph {A -> B}',
    'flow.puml': '@startuml\nAlice -> Bob : Hello\n@enduml',
    'draw.drawio':
      '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Atlas" vertex="1" parent="1"><mxGeometry x="0" y="0" width="60" height="30" as="geometry"/></mxCell></root></mxGraphModel>',
    'demo.html': '<button onclick="this.textContent=42">Try</button>',
    'reader.md': '# File\n\n```artifact\n{"name":"cities.csv","src":"cities.csv"}\n```\n\n```javascript\n'
      + Array.from({length: 100}, (_, i) => `const row${i} = "${'example '.repeat(32)}";`).join('\n') + '\n```',
  };
  await Promise.all(
    Object.entries(samples).map(([name, content]) => writeFile(path.join(root, name), content)),
  );
  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
    { env: { ...process.env, DATA_DIR: root }, stdio: 'ignore', windowsHide: true },
  );
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error('Test server stopped');
    try {
      if ((await fetch(origin + '/api/health')).ok) break;
    } catch {}
    await delay(200);
  }
  const { chromium } = appRequire('playwright');
  browser = await chromium.launch(browserOptions);
  assert.equal((await (await fetch(origin+'/api/libraries/session')).json()).readOnly,true);
  const page = await browser.newPage({locale:'en-US'});
  await page.context().addCookies([{name:'atlas-locale',value:'en',url:origin}]);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return ['http:', 'https:'].includes(url.protocol) && url.origin !== origin
      ? route.abort()
      : route.continue();
  });
  for (const file of ['cities.csv', 'reader.md', 'map.geojson', 'chart.dot', 'flow.puml', 'draw.drawio', 'demo.html']) {
    await page.goto(origin + '/docs/project/' + file);
    const frame = page.frameLocator('.artifact-content iframe').first();
    if (file === 'demo.html') {
      const html = frame.frameLocator('iframe');
      await html.getByText('Try').click();
      await html.getByText('42', { exact: true }).waitFor();
      const headerZoom = page.locator('.preview-header-actions .preview-zoom-group').first();
      const zoomIn = headerZoom.getByRole('button', { name: 'Zoom in', exact: true });
      const zoomOut = headerZoom.getByRole('button', { name: 'Zoom out', exact: true });
      const resetBtn = headerZoom.getByRole('button', { name: /Zoom level:/ });
      const panBtn = headerZoom.getByRole('button', { name: /^Pan & zoom/ });
      await resetBtn.waitFor();
      assert.equal(await resetBtn.textContent(), '100%');
      const headerLayout = await page.locator('.preview-header').first().evaluate((hdr) => {
        const lbl = hdr.querySelector('.preview-header-label')?.getBoundingClientRect();
        const ctr = hdr.querySelector('.preview-header-center')?.getBoundingClientRect();
        const act = hdr.querySelector('.preview-header-actions')?.getBoundingClientRect();
        return { lblRight: lbl?.right || 0, ctrLeft: ctr?.left || 0, ctrRight: ctr?.right || 0, actLeft: act?.left || 0 };
      });
      assert.ok(headerLayout.lblRight <= headerLayout.ctrLeft + 1, 'label should sit left of mode controls');
      assert.ok(headerLayout.ctrRight <= headerLayout.actLeft + 1, 'mode controls should sit left of right actions');
      await zoomIn.click();
      assert.equal(await resetBtn.textContent(), '120%');
      const scaledBox = await page
        .locator('.preview-zoom-viewport .preview-zoom-content')
        .first()
        .evaluate((el) => el.style.zoom);
      assert.equal(scaledBox, '1.2');
      await zoomOut.click();
      assert.equal(await resetBtn.textContent(), '100%');
      await zoomOut.click();
      assert.equal(await resetBtn.textContent(), '83%');
      const zoomedOutLayout = await page.locator('.artifact-iframe-viewport').first().evaluate((vp) => {
        const inner = vp.querySelector('.preview-zoom-content');
        return { vpWidth: vp.clientWidth, innerWidth: inner ? parseFloat(inner.style.width) : 0 };
      });
      assert.ok(zoomedOutLayout.innerWidth > zoomedOutLayout.vpWidth, 'zooming out should widen virtual iframe');
      await panBtn.click();
      assert.equal(await panBtn.getAttribute('aria-pressed'), 'true');
      await panBtn.click();
      assert.equal(await panBtn.getAttribute('aria-pressed'), 'false');
      await resetBtn.click();
      assert.equal(await resetBtn.textContent(), '100%');
      // Verify Ctrl+wheel and middle-mouse drag over zoomed HTML canvas.
      const viewport = page.locator('.artifact-iframe-viewport').first();
      let vpBox = await viewport.boundingBox();
      assert.ok(vpBox);
      await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2);
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -120);
      await page.keyboard.up('Control');
      assert.notEqual(await resetBtn.textContent(), '100%');
      await viewport.scrollIntoViewIfNeeded();
      await viewport.evaluate(vp => vp.scrollTo(0,0));
      vpBox = await viewport.boundingBox();
      await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2);
      await page.mouse.down({ button: 'middle' });
      await page.locator('.preview-pan-shield').waitFor();
      await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2 - 40, { steps: 8 });
      await page.mouse.up({ button: 'middle' });
      await page.waitForFunction(() => document.querySelector('.artifact-iframe-viewport').scrollTop > 0);
      await html.locator('html[data-atlas-dragging]').waitFor({ state: 'detached' });
      const afterPan = await viewport.evaluate(vp => vp.scrollTop);
      await page.keyboard.down('Alt');
      await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2);
      await page.mouse.down({ button: 'left' });
      await page.locator('.preview-pan-shield').waitFor();
      await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2 + 25, { steps: 6 });
      await page.mouse.up({ button: 'left' });
      await page.keyboard.up('Alt');
      await page.waitForFunction(top => document.querySelector('.artifact-iframe-viewport').scrollTop < top, afterPan);
      await page.getByRole('button', { name: 'View fullscreen', exact: true }).first().click();
      const modalOrder = await page.locator('.expanded-preview .preview-header-actions').evaluate((act) => {
        const zoom = act.querySelector('.preview-zoom-group')?.getBoundingClientRect();
        const close = act.querySelector('button[aria-label="Close"]')?.getBoundingClientRect();
        return { zoomRight: zoom?.right || 0, closeLeft: close?.left || 0 };
      });
      assert.ok(modalOrder.closeLeft >= modalOrder.zoomRight - 1, 'Close button must sit right of zoom controls');
      const originalViewport = page.viewportSize();
      for (const width of [2558, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const modes = await page.locator('.expanded-preview > .preview-header .preview-header-center .preview-mode-group').boundingBox();
        assert.ok(Math.abs(modes.x + modes.width / 2 - width / 2) <= 1, `Fullscreen modes should be centered at ${width}px`);
      }
      await page.setViewportSize(originalViewport);
      await page.keyboard.press('Escape');
      await resetBtn.click();
      assert.equal(await resetBtn.textContent(), '100%');
    } else {
      await frame.locator('body[data-ready]').waitFor();
      await page.locator('.preview-header-actions .preview-zoom-group').first().waitFor();
      if(file==='chart.dot'||file==='flow.puml'){
        const headerZoom = page.locator('.preview-header-actions .preview-zoom-group').first();
        const pctBtn = headerZoom.getByRole('button', { name: /Zoom level:/ });
        const beforePct = await pctBtn.textContent();
        await headerZoom.getByRole('button', { name: 'Zoom in', exact: true }).click();
        await page.waitForFunction(
          ([prev]) => {
            const b = document.querySelector('.preview-header-actions .preview-zoom-reset');
            return Boolean(b && b.textContent !== prev);
          },
          [beforePct],
        );
        assert.notEqual(await pctBtn.textContent(), beforePct, `${file} header zoom should update viewer zoom`);
        if(file==='chart.dot'){
          const diagram=frame.locator('.viewer-stage-content');
          const viewer=await (await frame.owner().elementHandle()).contentFrame();
          const initial=await diagram.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).f);
          const box=await frame.locator('.viewer-stage-viewport').boundingBox();
          const x=box.x+100,y=box.y+100;
          await page.mouse.move(x,y);
          await page.mouse.down();
          await page.mouse.move(x,y-120,{steps:8});
          await page.mouse.up();
          assert.equal(await diagram.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).f),initial);
          await page.mouse.move(x,y);
          await page.mouse.down({button:'middle'});
          await page.mouse.move(x,y-120,{steps:8});
          await page.mouse.up({button:'middle'});
          await viewer.waitForFunction(value=>new DOMMatrix(getComputedStyle(document.querySelector('.viewer-stage-content')).transform).f <= value-115,initial);
        }
        if(file==='flow.puml'){
          await frame.locator('svg').first().waitFor();
          await frame.getByText('Hello').first().waitFor();
        }
        const download=page.waitForEvent('download');
        await page.getByRole('button',{name:'SVG',exact:true}).click();
        assert.match((await download).suggestedFilename(),/\.svg$/);
      }
      if(file==='cities.csv'){
        const zoom = page.locator('.preview-zoom-group').first();
        const reset = zoom.getByRole('button', { name: /Zoom level:/ });
        const viewer = await (await frame.owner().elementHandle()).contentFrame();
        const scroller = frame.locator('.viewer-table-wrap');
        await scroller.evaluate(el => { el.style.maxHeight = '200px'; });
        const hand = zoom.getByRole('button', { name: /^Pan & zoom/ });
        await hand.click();
        await frame.locator('html[data-atlas-pan]').waitFor();
        const box = await scroller.boundingBox();
        const x = box.x + 50, y = box.y + 125;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y - 110, { steps: 8 });
        await page.mouse.up();
        await viewer.waitForFunction(() => document.querySelector('.viewer-table-wrap').scrollTop > 100);
        await hand.click();
        const pixelRatio = await viewer.evaluate(() => window.devicePixelRatio);
        await zoom.getByRole('button', { name: 'Zoom out', exact: true }).click();
        await viewer.waitForFunction(
          (ratio) => Math.abs(window.devicePixelRatio / ratio - 0.8333) < 0.01,
          pixelRatio,
        );
        await reset.click();
        await page.getByRole('button',{name:'Split',exact:true}).click();
        await page.locator('.artifact-content .monaco-editor').waitFor();
      }
      if (file === 'draw.drawio') await frame.getByText('Atlas', { exact: true }).first().waitFor();
      if (file === 'cities.csv' || file === 'reader.md') {
        await frame.getByText('Paris', { exact: true }).waitFor();
        await frame.locator('input').fill('Lyon');
        await frame.getByText('Paris', { exact: true }).waitFor({ state: 'detached' });
      }
      if(file==='reader.md'){
        const code=page.locator('.expandable-preview').filter({has:page.locator('.md-monaco')});
        const editor=code.locator('.monaco-editor');
        await editor.waitFor();
        await code.getByRole('button',{name:/^Pan & zoom/}).click();
        await editor.scrollIntoViewIfNeeded();
        const box=await editor.boundingBox();
        const x=box.x+200,y=box.y+130;
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x-120,y-100,{steps:8});
        await page.mouse.up();
        await page.waitForFunction(()=>{
          const lines=document.querySelector('.md-monaco .lines-content');
          return lines && parseFloat(lines.style.left)<-25 && parseFloat(lines.style.top)<-25;
        });
      }
    }
  }
  assert.equal((await fetch(origin + '/api/docs/project/db.json?bytes=1')).ok, false);
  console.log('PASS registry detection, project previews, Markdown embed, offline interaction and filtering');
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
