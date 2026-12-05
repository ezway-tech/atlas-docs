import path from 'node:path';
import { mkdir, writeFile, readdir, cp } from 'node:fs/promises';
import { appRoot, appRequire } from '../dependencies.mjs';
const { build } = appRequire('esbuild');
const src = path.join(appRoot, 'src/viewers'),
  out = path.join(appRoot, 'public/atlas-viewers');
await mkdir(out, { recursive: true });
await cp(path.join(appRoot, 'node_modules/monaco-editor/min/vs'), path.join(out, 'monaco/vs'), {
  recursive: true,
});
for (const file of await readdir(src)) {
  if (file === 'dom.js' || !file.endsWith('.js')) continue;
  const engine = path.basename(file, '.js');
  const result = await build({
    entryPoints: [path.join(src, file)],
    bundle: true,
    format: 'iife',
    globalName: 'AtlasRenderer',
    minify: true,
    write: false,
    outdir: out,
    define: { 'process.env.NODE_ENV': '"production"' },
    conditions: ['production'],
    external: ['node:*', 'fs', 'path', 'crypto'],
    loader: Object.fromEntries(
      ['.png', '.gif', '.svg', '.woff', '.woff2', '.ttf', '.eot'].map((ext) => [ext, 'dataurl']),
    ),
    logLevel: 'silent',
  });
  const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
  const css = result.outputFiles.find((f) => f.path.endsWith('.css'))?.text || '';
  const paperEngines = new Set(['docx', 'excalidraw', 'drawio', 'bpmn', 'geo', 'dot', 'vega']);
  const surfaceAttr = paperEngines.has(engine) ? ' data-surface="paper"' : '';
  const policy =
    "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; connect-src data: blob:; worker-src blob:; frame-src about:; base-uri 'none'; form-action 'none'";
  const boot = `addEventListener('message',async function receive(e){if(e.source!==parent)return;removeEventListener('message',receive);try{const applyTheme=d=>{if(document.documentElement.dataset.surface!=='paper')document.documentElement.dataset.theme=d?'dark':'light';};applyTheme(Boolean(e.data?.dark));await AtlasRenderer.render(e.data);document.body.dataset.ready='true';
    addEventListener('message',event=>{
      if(event.source!==parent)return;
      if(event.data?.action==='theme'){applyTheme(Boolean(event.data.dark));return;}
      if(event.data?.action!=='exportSvg')return;
      const svg=document.querySelector('.djs-container svg, body > svg, div > svg')||document.querySelector('svg');
      if(!svg)return;
      const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
      const link=document.createElement('a');link.href=url;link.download=e.data.name+'.svg';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });}catch(error){document.body.textContent=error.message;document.body.setAttribute('role','alert');}});`;
  const styles =
    `:root{--v-bg:#fff;--v-surface:#fff;--v-soft:#f1f4fa;--v-line:#dce3ee;--v-ink:#1e2c44;--v-body:#455570;--v-muted:#6f7f99;--v-accent:#4c68e5}` +
    `html[data-theme=dark]{--v-bg:#0f1724;--v-surface:#172132;--v-soft:#1e2d42;--v-line:#293b54;--v-ink:#eaf0fb;--v-body:#bdcade;--v-muted:#879ab5;--v-accent:#9baeff}` +
    `html,body{height:100%;margin:0;background:var(--v-bg);color:var(--v-ink);font:13px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif}` +
    `body{box-sizing:border-box;padding:12px}` +
    `body.viewer-bleed{padding:0;overflow:hidden}` +
    `.viewer-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px}` +
    `.viewer-toolbar input,.viewer-toolbar select{font:inherit;height:32px;padding:0 10px;border:1px solid var(--v-line);border-radius:7px;background:var(--v-surface);color:var(--v-ink);outline:none}` +
    `.viewer-toolbar input[type=search]{flex:1;min-width:150px}` +
    `.viewer-toolbar input:focus,.viewer-toolbar select:focus{border-color:var(--v-accent)}` +
    `.viewer-pager{display:inline-flex;align-items:center;gap:6px;margin-left:auto}` +
    `.viewer-pager button,button{font:inherit;height:32px;min-width:32px;padding:0 10px;border:1px solid var(--v-line);border-radius:7px;background:var(--v-surface);color:var(--v-ink);cursor:pointer}` +
    `.viewer-pager button:hover:not(:disabled),button:hover:not(:disabled){background:var(--v-soft)}` +
    `button:disabled{opacity:.45;cursor:default}` +
    `.viewer-pager span{min-width:24px;text-align:center;color:var(--v-muted);font-variant-numeric:tabular-nums}` +
    `.viewer-table-wrap{overflow:auto;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface)}` +
    `table{width:100%;border-collapse:collapse;font-size:12.5px}` +
    `th,td{border-bottom:1px solid var(--v-line);border-right:1px solid var(--v-line);padding:7px 10px;text-align:left;white-space:nowrap}` +
    `th:last-child,td:last-child{border-right:0}` +
    `tr:last-child td{border-bottom:0}` +
    `th{background:var(--v-soft);color:var(--v-ink);font-weight:650;position:sticky;top:0}` +
    `details{padding-left:14px;line-height:1.7}` +
    `summary{cursor:pointer;font-weight:600;color:var(--v-ink)}` +
    `img{max-width:100%;height:auto}` +
    `pre{white-space:pre-wrap;margin:8px 0;padding:10px 12px;border-radius:8px;background:var(--v-soft);color:var(--v-ink);overflow:auto}` +
    `section{border-bottom:1px solid var(--v-line);padding:10px 0}` +
    `iframe{width:100%;border:0}${css}`;
  await writeFile(
    path.join(out, engine + '.txt'),
    `<!doctype html><html${surfaceAttr}><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${styles}</style><body><script>${js}\n${boot}</script></body></html>`,
  );
}
