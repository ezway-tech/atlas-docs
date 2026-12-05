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
    'cities.csv': 'City,Value\nParis,12\nLyon,1',
    'map.geojson': '{"type":"Point","coordinates":[2,48]}',
    'chart.dot': 'digraph {A -> B}',
    'flow.puml': '@startuml\nAlice -> Bob : Hello\n@enduml',
    'draw.drawio':
      '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Atlas" vertex="1" parent="1"><mxGeometry x="0" y="0" width="60" height="30" as="geometry"/></mxCell></root></mxGraphModel>',
    'demo.html': '<button onclick="this.textContent=42">Try</button>',
    'reader.md': '# File\n\n```artifact\n{"name":"cities.csv","src":"cities.csv"}\n```',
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
    } else {
      await frame.locator('body[data-ready]').waitFor();
      if(file==='chart.dot'||file==='flow.puml'){
        if(file==='flow.puml'){
          await frame.locator('svg').first().waitFor();
          await frame.getByText('Hello').first().waitFor();
        }
        const download=page.waitForEvent('download');
        await page.getByRole('button',{name:'SVG',exact:true}).click();
        assert.match((await download).suggestedFilename(),/\.svg$/);
      }
      if(file==='cities.csv'){
        await page.getByRole('button',{name:'Split',exact:true}).click();
        await page.locator('.artifact-content .monaco-editor').waitFor();
      }
      if (file === 'draw.drawio') await frame.getByText('Atlas', { exact: true }).first().waitFor();
      if (file === 'cities.csv' || file === 'reader.md') {
        await frame.getByText('Paris', { exact: true }).waitFor();
        await frame.locator('input').fill('Lyon');
        await frame.getByText('Paris', { exact: true }).waitFor({ state: 'detached' });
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
