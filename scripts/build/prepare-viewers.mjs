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
  const policy =
    "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; connect-src data: blob:; worker-src blob:; frame-src about:; base-uri 'none'; form-action 'none'";
  const boot = `addEventListener('message',async function receive(e){if(e.source!==parent)return;removeEventListener('message',receive);try{await AtlasRenderer.render(e.data);document.body.dataset.ready='true';
    addEventListener('message',event=>{
      if(event.source!==parent||event.data?.action!=='exportSvg')return;
      const svg=document.querySelector('svg');
      if(!svg)return;
      const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
      const link=document.createElement('a');link.href=url;link.download=e.data.name+'.svg';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });}catch(error){document.body.textContent=error.message;document.body.setAttribute('role','alert');}});`;
  await writeFile(
    path.join(out, engine + '.txt'),
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>html,body{height:100%;margin:0;background:white;color:#253247;font:14px system-ui}body{box-sizing:border-box;padding:6px}input,select,button{font:inherit;margin:3px}th,td{border:1px solid #ccd3df;padding:5px 8px;text-align:left}table{border-collapse:collapse}details{padding-left:12px}img{max-width:100%}pre{white-space:pre-wrap}section{border-bottom:1px solid #ccd3df;padding:8px}iframe{width:98%}${css}</style><body><script>${js}\n${boot}</script></body>`,
  );
}
