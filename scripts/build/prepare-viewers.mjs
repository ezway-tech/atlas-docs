import path from 'node:path';
import { mkdir, writeFile, readdir, cp } from 'node:fs/promises';
import { appRoot, appRequire } from '../dependencies.mjs';
const { build } = appRequire('esbuild');
const src = path.join(appRoot, 'src/viewers'),
  out = path.join(appRoot, 'public/atlas-viewers');
await mkdir(out, { recursive: true });
const d2Root = path.join(appRoot, 'node_modules/@d2lang/d2');
await cp(path.join(d2Root, 'dist/browser/index.js'), path.join(out, 'd2-0.3.0.mjs'));
for (const file of ['LICENSE.txt', 'THIRD_PARTY_NOTICES.txt']) {
  await cp(path.join(d2Root, file), path.join(out, 'd2-' + file));
}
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
  const paperEngines = new Set(['excalidraw', 'drawio', 'bpmn', 'dot']);
  const surfaceAttr = paperEngines.has(engine) ? ' data-surface="paper"' : '';
  const policy =
    "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; connect-src data: blob:; worker-src blob:; frame-src about:; base-uri 'none'; form-action 'none'";
  const gestureBridge = `if(!window.__atlasHasOwnZoom){let gd=null,gsp=false;const gPan=(e)=>e.button===1||(e.button===0&&(e.altKey||gsp));addEventListener('keydown',ev=>{if(ev.code==='Space'&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey)gsp=true;},true);addEventListener('keyup',ev=>{if(ev.code==='Space')gsp=false;},true);addEventListener('blur',()=>{gsp=false;gd=null;});addEventListener('mousedown',ev=>{if(!gPan(ev))return;ev.preventDefault();ev.stopPropagation();gd={x:ev.clientX,y:ev.clientY};},{capture:true,passive:false});addEventListener('auxclick',ev=>{if(ev.button===1)ev.preventDefault();},{capture:true,passive:false});addEventListener('click',ev=>{if(ev.button===1)ev.preventDefault();},{capture:true,passive:false});addEventListener('mousemove',ev=>{if(!gd)return;if(ev.buttons===0){gd=null;return;}const dx=ev.clientX-gd.x,dy=ev.clientY-gd.y;gd={x:ev.clientX,y:ev.clientY};if(dx!==0||dy!==0)parent.postMessage({__atlasHtmlGesture:true,type:'panMove',dx,dy},'*');},true);addEventListener('mouseup',()=>{gd=null;},true);addEventListener('wheel',ev=>{if(!ev.ctrlKey&&!ev.metaKey)return;ev.preventDefault();parent.postMessage({__atlasHtmlGesture:true,type:'wheelZoom',deltaY:ev.deltaY,clientX:ev.clientX,clientY:ev.clientY},'*');},{passive:false,capture:true});}`;
  const boot = `addEventListener('message',async function receive(e){if(e.source!==parent)return;removeEventListener('message',receive);try{const applyTheme=(d,t)=>{if(document.documentElement.dataset.surface==='paper')return;const r=document.documentElement;r.dataset.theme=d?'dark':'light';const m={bg:'--v-bg',surface:'--v-surface',soft:'--v-soft',line:'--v-line',ink:'--v-ink',body:'--v-body',muted:'--v-muted',accent:'--v-accent',accentInk:'--v-accent-ink',danger:'--v-danger',success:'--v-str',warn:'--v-bool'};for(const [k,v] of Object.entries(m)){if(t&&typeof t[k]==='string')r.style.setProperty(v,t[k]);else r.style.removeProperty(v);}};applyTheme(Boolean(e.data?.dark),e.data?.theme);await AtlasRenderer.render(e.data);document.body.dataset.ready='true';${gestureBridge}
    addEventListener('message',event=>{
      if(event.source!==parent)return;
      if(event.data?.action==='theme'){applyTheme(Boolean(event.data.dark),event.data.theme);return;}
      const act=event.data?.action;
      if(act!=='exportSvg'&&act!=='exportPng')return;
      const svg=document.querySelector('.djs-container svg, .viewer-stage-content > svg, .drawio-host svg, body > svg, div > svg')||document.querySelector('svg');
      if(!svg)return;
      const base=(event.data?.name||'diagram').replace(/\\.[^.]+$/,'');
      const xmlText=new XMLSerializer().serializeToString(svg);
      if(act==='exportSvg'){
        const url=URL.createObjectURL(new Blob([xmlText],{type:'image/svg+xml'}));
        const link=document.createElement('a');link.href=url;link.download=base+'.svg';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        return;
      }
      const img=new Image();
      const url=URL.createObjectURL(new Blob([xmlText],{type:'image/svg+xml;charset=utf-8'}));
      img.onload=()=>{
        const vb=svg.viewBox?.baseVal;
        const w=Math.max(1,Math.ceil(vb?.width||Number(svg.getAttribute('width'))||svg.getBoundingClientRect().width||800));
        const h=Math.max(1,Math.ceil(vb?.height||Number(svg.getAttribute('height'))||svg.getBoundingClientRect().height||600));
        const c=document.createElement('canvas');c.width=w*2;c.height=h*2;
        const ctx=c.getContext('2d');ctx.scale(2,2);ctx.drawImage(img,0,0,w,h);
        URL.revokeObjectURL(url);
        c.toBlob(blob=>{
          if(!blob)return;
          const pu=URL.createObjectURL(blob);const link=document.createElement('a');link.href=pu;link.download=base+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(pu),1000);
        },'image/png');
      };
      img.src=url;
    });}catch(error){document.body.textContent=error.message;document.body.setAttribute('role','alert');}});`;
  const styles =
    `:root{--v-bg:#fff;--v-surface:#fff;--v-soft:#f1f4fa;--v-line:#dce3ee;--v-ink:#1e2c44;--v-body:#455570;--v-muted:#596880;--v-accent:#4460dc;--v-accent-ink:#fff;--v-danger:#c43b45;--v-str:#15803d;--v-num:#2563eb;--v-bool:#9a4706;--v-tag:#4338ca}` +
    `html[data-theme=dark]{--v-bg:#0f1724;--v-surface:#172132;--v-soft:#1e2d42;--v-line:#293b54;--v-ink:#eaf0fb;--v-body:#bdcade;--v-muted:#8ea1bd;--v-accent:#9baeff;--v-accent-ink:#0f1724;--v-danger:#f4878e;--v-str:#67d99b;--v-num:#60a5fa;--v-bool:#f6be4f;--v-tag:#a5b4fc}` +
    `html,body{height:100%;margin:0;background:var(--v-bg);color:var(--v-ink);font:13px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif}` +
    `body{box-sizing:border-box;padding:12px}` +
    `body.viewer-bleed{padding:0;overflow:hidden}` +
    `.viewer-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px}` +
    `.ui-search-box{display:flex;align-items:center;gap:8px;flex:1;min-width:150px;height:34px;padding:0 10px;border:1px solid var(--v-line);border-radius:9px;background:var(--v-soft);color:var(--v-muted)}` +
    `.ui-search-box:focus-within{outline:2px solid var(--v-accent);outline-offset:1px}` +
    `.ui-search-box svg{flex-shrink:0}` +
    `.ui-search-box input{flex:1;min-width:0;border:0;background:transparent;color:var(--v-ink);font:inherit;outline:none}` +
    `.viewer-pager{display:inline-flex;align-items:center;gap:4px;margin-left:auto}` +
    `.ui-button,button{font:inherit;height:34px;min-width:34px;padding:0 11px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface);color:var(--v-ink);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:12px;font-weight:600}` +
    `.ui-button.btn.ghost{background:var(--v-soft);color:var(--v-body);border:1px solid var(--v-line)}` +
    `.ui-button.btn.ui-size-sm{height:34px;min-height:34px;padding:0 10px}` +
    `.ui-icon-button{width:34px;height:34px;min-width:34px;padding:0}` +
    `.ui-button:hover:not(:disabled),button:hover:not(:disabled){background:var(--v-soft);color:var(--v-ink)}` +
    `.ui-button.is-active{background:color-mix(in srgb,var(--v-accent) 16%,transparent);color:var(--v-accent);border-color:var(--v-accent)}` +
    `.ui-button:focus-visible,button:focus-visible{outline:2px solid var(--v-accent);outline-offset:2px}` +
    `.is-hidden{display:none!important}` +
    `button:disabled{opacity:.45;cursor:default}` +
    `.viewer-pager span{min-width:24px;text-align:center;color:var(--v-muted);font-variant-numeric:tabular-nums}` +
    `.viewer-grid-count,.tree-match-count{color:var(--v-muted);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}` +
    `.viewer-shell{display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;background:var(--v-bg)}` +
    `.viewer-shell>.viewer-toolbar{margin:0;padding:8px 12px;border-bottom:1px solid var(--v-line);background:var(--v-surface);flex-shrink:0}` +
    `.viewer-scroll{flex:1;min-height:0;overflow:auto;padding:12px 14px}` +
    `.viewer-table-wrap{overflow:auto;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface)}` +
    `.viewer-sort-btn{border:0;background:transparent;width:100%;height:auto;min-width:0;padding:0;justify-content:space-between;gap:6px;font:inherit;color:inherit;border-radius:4px}` +
    `.viewer-sort-btn:hover{background:transparent;color:var(--v-accent)}` +
    `.viewer-sort-ind{font-size:11px;color:var(--v-muted);opacity:.5}` +
    `.viewer-sort-ind.is-active{opacity:1;color:var(--v-accent)}` +
    `.viewer-formula-bar{margin-bottom:8px;padding:6px 10px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-soft);color:var(--v-ink);font:12px/1.4 ui-monospace,monospace}` +
    `td.has-formula{text-decoration:underline dotted var(--v-accent);cursor:pointer}` +
    `.viewer-stats-drawer{margin-bottom:10px}` +
    `.viewer-stats-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px}` +
    `.viewer-stat-card{padding:8px 10px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface);display:flex;flex-direction:column;gap:2px;font-size:11.5px}` +
    `.viewer-stat-card strong{color:var(--v-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}` +
    `.viewer-stat-card span{color:var(--v-muted);font-variant-numeric:tabular-nums}` +
    `table{width:100%;border-collapse:collapse;font-size:12.5px}` +
    `th,td{border-bottom:1px solid var(--v-line);border-right:1px solid var(--v-line);padding:7px 10px;text-align:left;white-space:nowrap}` +
    `th:last-child,td:last-child{border-right:0}` +
    `tr:last-child td{border-bottom:0}` +
    `th{background:var(--v-soft);color:var(--v-ink);font-weight:650;position:sticky;top:0;z-index:2}` +
    `.viewer-stage-shell{display:flex;flex-direction:column;height:100%;width:100%;background:var(--v-bg)}` +
    `.viewer-stage-shell>.viewer-toolbar{margin:0;padding:8px 12px;border-bottom:1px solid var(--v-line);background:var(--v-surface);flex-shrink:0}` +
    `.viewer-stage-viewport{position:relative;flex:1;min-height:0;overflow:hidden;cursor:grab;touch-action:none}` +
    `.viewer-stage-viewport.is-dragging{cursor:grabbing}` +
    `.viewer-stage-content{position:absolute;top:0;left:0;transform-origin:0 0}` +
    `.viewer-zoom-bar{position:absolute;top:10px;right:10px;z-index:20;display:inline-flex;align-items:center;gap:4px;padding:4px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface);box-shadow:0 4px 14px #0002}` +
    `.viewer-zoom-bar button{height:28px;min-width:28px;padding:0 8px;border:0;background:transparent;font-size:12px;font-weight:600}` +
    `.viewer-zoom-pct{font-size:11px;color:var(--v-muted);padding:0 4px;font-variant-numeric:tabular-nums}` +
    `.viewer-zoom-find{width:110px;height:26px;padding:0 8px;border:1px solid var(--v-line);border-radius:6px;background:var(--v-soft);color:var(--v-ink);font:12px inherit;outline:none}` +
    `.svg-search-hit{filter:drop-shadow(0 0 6px var(--v-accent))}` +
    `.drawio-viewport{cursor:default}` +
    `.drawio-host,.bpmn-host{width:100%;height:100%;overflow:auto}` +
    `.bpmn-inspector,.xmind-detail{position:absolute;left:12px;bottom:12px;z-index:25;max-width:min(360px,calc(100% - 24px));padding:10px 12px;border:1px solid var(--v-line);border-radius:9px;background:var(--v-surface);color:var(--v-ink);box-shadow:0 6px 20px #0003;font-size:12px}` +
    `.bpmn-inspector-head,.xmind-detail-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}` +
    `.bpmn-inspector-head span{color:var(--v-accent);font-size:11px;font-weight:600}` +
    `.bpmn-inspector-id{display:block;font:11px ui-monospace,monospace;color:var(--v-muted)}` +
    `.bpmn-inspector-doc,.xmind-note{margin:6px 0 0;color:var(--v-body);line-height:1.45;white-space:pre-wrap}` +
    `.xmind-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}` +
    `.xmind-tag{padding:1px 7px;border-radius:99px;background:var(--v-soft);color:var(--v-accent);font-size:11px}` +
    `.pptx-shell{display:flex;flex-direction:column;height:100%;width:100%;background:var(--v-bg)}` +
    `.pptx-stage{flex:1;min-height:0;overflow:auto;display:flex;align-items:center;justify-content:center;padding:16px}` +
    `.pptx-slide-frame{max-width:100%;max-height:100%;display:flex;align-items:center;justify-content:center;background:#fff;border-radius:6px;overflow:hidden;box-shadow:0 6px 24px #0003}` +
    `.pptx-slide-frame canvas{display:block;max-width:100%;max-height:calc(100vh - 110px);width:auto;height:auto}` +
    `.pptx-grid{flex:1;min-height:0;overflow:auto;padding:16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px;align-content:start}` +
    `.pptx-grid-card{height:auto;flex-direction:column;align-items:stretch;padding:8px;text-align:left;gap:8px;border:1px solid var(--v-line);border-radius:9px;background:var(--v-surface)}` +
    `.pptx-grid-card.is-active{border-color:var(--v-accent);outline:2px solid var(--v-accent)}` +
    `.pptx-grid-thumb{aspect-ratio:16/9;background:#fff;border-radius:5px;overflow:hidden;border:1px solid var(--v-line);display:flex;align-items:center;justify-content:center}` +
    `.pptx-grid-thumb canvas{width:100%;height:100%;object-fit:contain}` +
    `.pptx-grid-caption{display:flex;flex-direction:column;gap:2px;min-width:0}` +
    `.pptx-grid-caption strong{font-size:12px;color:var(--v-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}` +
    `.pptx-grid-caption span{font-size:11px;color:var(--v-muted);font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}` +
    `.pptx-notes{flex-shrink:0;max-height:140px;overflow:auto;border-top:1px solid var(--v-line);background:var(--v-surface);padding:10px 14px}` +
    `.pptx-notes-head{font-size:11px;font-weight:700;color:var(--v-muted);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px}` +
    `.pptx-notes-body{font-size:12.5px;color:var(--v-ink);white-space:pre-wrap}` +
    `.docx-shell{display:flex;flex-direction:column;height:100%;width:100%;overflow:hidden;background:var(--v-bg)}` +
    `.docx-toolbar{margin:0;padding:8px 12px;border-bottom:1px solid var(--v-line);background:var(--v-surface);flex-shrink:0}` +
    `.docx-status,.docx-stats{color:var(--v-muted);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}` +
    `.docx-stats{margin-left:auto}` +
    `.docx-zoom-group{display:inline-flex;align-items:center;gap:4px}` +
    `.docx-workspace{display:flex;flex:1;min-height:0;overflow:hidden}` +
    `.docx-outline{width:230px;flex-shrink:0;border-right:1px solid var(--v-line);background:var(--v-surface);display:flex;flex-direction:column;overflow:hidden}` +
    `.docx-outline-head{padding:10px 12px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--v-muted);border-bottom:1px solid var(--v-line)}` +
    `.docx-outline-list{flex:1;overflow:auto;padding:6px}` +
    `.docx-outline-item{width:100%;height:auto;min-height:28px;justify-content:flex-start;text-align:left;padding:5px 8px;border:0;background:transparent;font-size:12px;font-weight:500;color:var(--v-body);border-radius:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}` +
    `.docx-outline-item.is-h1{font-weight:650;color:var(--v-ink)}` +
    `.docx-outline-item.is-active{background:color-mix(in srgb,var(--v-accent) 14%,transparent);color:var(--v-accent);font-weight:650}` +
    `.docx-outline-empty{padding:10px 12px;font-size:12px;color:var(--v-muted);margin:0}` +
    `.docx-main{flex:1;min-width:0;overflow:auto}` +
    `.docx-stage{min-width:0}` +
    `mark.docx-hit{background:#fde047;color:#1e2c44;border-radius:2px;padding:0 1px}` +
    `mark.docx-hit.is-current{background:#f97316;color:#fff}` +
    `.schema-panel,.sql-console{display:flex;flex-direction:column;gap:12px}` +
    `.schema-summary{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface)}` +
    `.schema-summary span{color:var(--v-muted);font-size:12px}` +
    `.schema-subhead{margin:4px 0 0;font-size:12px;color:var(--v-muted)}` +
    `.schema-list{margin:0;padding-left:18px;font-size:12px;color:var(--v-body)}` +
    `.schema-ddl{margin:0;padding:10px 12px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-soft);font:12px/1.5 ui-monospace,monospace;overflow:auto}` +
    `.sql-editor-box{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface)}` +
    `.sql-textarea{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--v-line);border-radius:7px;background:var(--v-bg);color:var(--v-ink);font:12.5px/1.5 ui-monospace,monospace;resize:vertical;outline:none}` +
    `.sql-textarea:focus{border-color:var(--v-accent)}` +
    `.sql-editor-actions{display:flex;align-items:center;gap:10px}` +
    `.sql-msg{font-size:12px;color:var(--v-muted)}` +
    `.sql-msg.is-error{color:var(--v-danger)}` +
    `.sql-out .viewer-shell{height:auto}` +
    `.tree-inspector{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;padding:6px 10px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface)}` +
    `.tree-inspector-path{flex:1;min-width:120px;font:12px ui-monospace,monospace;color:var(--v-accent);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}` +
    `.geo-shell{display:flex;height:100%;width:100%;position:relative}` +
    `.geo-sidebar{width:240px;flex-shrink:0;border-right:1px solid var(--v-line);background:var(--v-surface);display:flex;flex-direction:column;gap:8px;padding:10px;overflow:hidden}` +
    `.geo-summary{font-size:11px;color:var(--v-muted)}` +
    `.geo-list{flex:1;overflow:auto;display:flex;flex-direction:column;gap:4px}` +
    `.geo-item{height:auto;min-height:0;padding:7px 9px;border:1px solid var(--v-line);border-radius:7px;background:var(--v-bg);display:flex;flex-direction:column;align-items:flex-start;text-align:left;gap:2px}` +
    `.geo-item strong{font-size:12px;color:var(--v-ink)}` +
    `.geo-item span{font-size:11px;color:var(--v-muted);font-weight:400}` +
    `.nb-bar{justify-content:space-between}` +
    `.nb-meta-badge{font-size:12px;color:var(--v-muted);font-variant-numeric:tabular-nums}` +
    `.nb-outline{max-width:960px;margin:0 auto 12px;padding:10px 12px;border:1px solid var(--v-line);border-radius:9px;background:var(--v-surface)}` +
    `.nb-outline-title{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--v-muted);margin-bottom:6px}` +
    `.nb-outline-list{display:flex;flex-direction:column;gap:2px}` +
    `.nb-outline-item{height:auto;min-height:26px;padding:4px 8px;border:0;background:transparent;justify-content:flex-start;text-align:left;font-size:12px;color:var(--v-ink)}` +
    `.nb-code-wrap{position:relative}` +
    `.nb-copy-btn{position:absolute;top:6px;right:6px;height:26px;min-height:26px;padding:0 8px;font-size:11px}` +
    `.tree-root{font:13px/1.65 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}` +
    `.tree-node>summary{list-style:none;display:flex;align-items:center;gap:4px;cursor:pointer;padding:2px 6px;border-radius:5px;user-select:none}` +
    `.tree-node>summary::-webkit-details-marker{display:none}` +
    `.tree-chevron{flex-shrink:0;color:var(--v-muted);transition:transform .12s ease}` +
    `.tree-node[open]>summary>.tree-chevron{transform:rotate(90deg)}` +
    `.tree-node>summary:hover,.tree-leaf:hover{background:var(--v-soft)}` +
    `.tree-children{padding-left:16px;margin-left:12px;border-left:1px solid var(--v-line)}` +
    `.tree-leaf{padding:2px 6px 2px 24px;border-radius:5px;overflow-wrap:anywhere}` +
    `.tree-hidden{display:none}` +
    `.tree-key{font-weight:600;color:var(--v-ink)}` +
    `.tree-punct{color:var(--v-muted);margin:0 6px 0 2px}` +
    `.tree-str{color:var(--v-str)}` +
    `.tree-num{color:var(--v-num)}` +
    `.tree-bool{color:var(--v-bool);font-weight:600}` +
    `.tree-null{color:var(--v-muted);font-style:italic}` +
    `.tree-tag{color:var(--v-tag);font-weight:600}` +
    `.tree-attr-name{color:var(--v-muted)}` +
    `.tree-xml-text{color:var(--v-ink);margin:0 4px}` +
    `.tree-badge{margin-left:8px;padding:1px 6px;border-radius:99px;background:var(--v-soft);color:var(--v-muted);font-size:11px}` +
    `.docx-wrapper{background:var(--v-bg)!important;padding:16px!important;overflow-x:auto!important}` +
    `.docx-wrapper>section.docx{box-shadow:0 4px 18px #0002!important;border:1px solid var(--v-line)!important;border-radius:6px;margin:0 auto 16px!important}` +
    `.vega-stage{min-height:100%;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box}` +
    `.vega-embed{max-width:100%}` +
    `.vega-embed summary{background:var(--v-surface)!important;color:var(--v-ink)!important;border:1px solid var(--v-line)!important;box-shadow:0 2px 8px #0002!important}` +
    `.vega-embed .vega-actions{background:var(--v-surface)!important;border:1px solid var(--v-line)!important;box-shadow:0 6px 20px #0003!important}` +
    `.vega-embed .vega-actions a{color:var(--v-ink)!important}` +
    `.vega-embed .vega-actions a:hover{background:var(--v-soft)!important}` +
    `.geo-canvas,.leaflet-container.geo-canvas{width:100%;height:100%;background:var(--v-bg)}` +
    `.geo-hud,.model-hud{position:absolute;top:10px;right:10px;z-index:500;display:inline-flex;align-items:center;gap:8px;padding:4px 6px 4px 10px;border:1px solid var(--v-line);border-radius:8px;background:var(--v-surface);color:var(--v-ink);font-size:12px;box-shadow:0 4px 14px #0002}` +
    `.geo-hud button,.model-hud button{height:26px;min-width:auto;padding:0 8px;font-size:12px;font-weight:600}` +
    `.model-hud span{color:var(--v-muted)}` +
    `.leaflet-control-zoom a,.leaflet-control-attribution,.leaflet-popup-content-wrapper,.leaflet-popup-tip{background:var(--v-surface)!important;color:var(--v-ink)!important;border-color:var(--v-line)!important}` +
    `.leaflet-control-zoom a:hover{background:var(--v-soft)!important}` +
    `.nb-root{display:flex;flex-direction:column;gap:12px;max-width:960px;margin:0 auto}` +
    `.nb-cell{border:1px solid var(--v-line);border-radius:9px;background:var(--v-surface);padding:12px;border-bottom:1px solid var(--v-line)}` +
    `.nb-md{color:var(--v-ink);line-height:1.6}` +
    `.nb-md h1,.nb-md h2,.nb-md h3{margin:0 0 8px}` +
    `.nb-md p{margin:4px 0}` +
    `.nb-row{display:grid;grid-template-columns:64px minmax(0,1fr);gap:10px;align-items:start}` +
    `.nb-out-row{margin-top:8px;padding-top:8px;border-top:1px dashed var(--v-line)}` +
    `.nb-prompt{font:600 11px/1.4 ui-monospace,monospace;color:var(--v-accent);padding:6px 4px;text-align:right;user-select:none}` +
    `.nb-prompt-out{color:var(--v-muted)}` +
    `.nb-code,.nb-text-out,.nb-error{margin:0;padding:10px 12px;border-radius:7px;font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow:auto;white-space:pre-wrap}` +
    `.nb-code{background:var(--v-soft);color:var(--v-ink);border:1px solid var(--v-line)}` +
    `.nb-text-out{background:transparent;color:var(--v-body);padding:4px 2px}` +
    `.nb-error{background:color-mix(in srgb,var(--v-danger) 12%,transparent);color:var(--v-danger);border:1px solid color-mix(in srgb,var(--v-danger) 35%,transparent)}` +
    `.nb-out iframe{width:100%;min-height:140px;border:0;background:#fff;border-radius:6px}` +
    `img{max-width:100%;height:auto}` +
    `pre{white-space:pre-wrap}` +
    `iframe{width:100%;border:0}${css}`;
  await writeFile(
    path.join(out, engine + '.txt'),
    `<!doctype html><html${surfaceAttr}><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${styles}</style><body><script>${js}\n${boot}</script></body></html>`,
  );
}
