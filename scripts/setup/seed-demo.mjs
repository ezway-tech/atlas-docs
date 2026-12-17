import {constants} from 'node:fs';
import {mkdir,readdir,readFile,lstat,link,copyFile,rm,rename,rmdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
export const demoRoot=process.env.ATLAS_DEMO_ROOT
  ? path.resolve(process.env.ATLAS_DEMO_ROOT)
  : path.resolve(here,'../../examples/little-cafe');

export async function sampleFiles(root){
  const files=[];
  async function walk(dir,prefix=''){
    for(const entry of await readdir(dir,{withFileTypes:true})){
      const rel=prefix+entry.name;
      if(entry.isSymbolicLink())throw Error('Demo must not contain symlinks: '+rel);
      if(entry.isDirectory())await walk(path.join(dir,entry.name),rel+'/');
      else if(entry.isFile())files.push(rel);
      else throw Error('Unsupported demo entry: '+rel);
    }
  }
  await walk(root);return files;
}

export async function validateDemo(root){
  const files=await sampleFiles(root),known=new Set(files);
  if(files.some(f=>f!=='db.json'&&!/^(docs|uploads|history)\/[a-zA-Z0-9_./ -]+$/.test(f)))throw Error('Unexpected demo file');
  const db=JSON.parse(await readFile(path.join(root,'db.json'),'utf8'));
  if(!['folders','assets','comments'].every(k=>Array.isArray(db[k]))||!db.settings||!db.navigationOrder)throw Error('Invalid demo database');
  const docs=files.filter(f=>f.startsWith('docs/'));
  if(!docs.length)throw Error('Demo has no documents');
  const ids=new Set(db.assets.map(a=>a.id));
  if(ids.size!==db.assets.length)throw Error('Duplicate demo asset');
  for(const a of db.assets){
    if(!/^[0-9a-f-]{36}$/.test(a.id)||!known.has('uploads/'+a.storedName))throw Error('Missing demo asset: '+a.id);
    if((await lstat(path.join(root,'uploads',a.storedName))).size!==a.size)throw Error('Invalid asset size: '+a.id);
  }
  for(const f of db.folders){
    if(!docs.some(d=>d.startsWith('docs/'+f.path+'/')))throw Error('Missing demo folder: '+f.path);
    if(f.imageId&&!ids.has(f.imageId))throw Error('Missing folder image');
  }
  for(const c of db.comments){
    if(!known.has('docs/'+c.docId+'.md'))throw Error('Missing comment document');
    if(c.quote&&!(await readFile(path.join(root,'docs',c.docId+'.md'),'utf8')).includes(c.quote))throw Error('Missing comment quote');
  }
  if(db.terms!==undefined){
    if(!Array.isArray(db.terms))throw Error('Invalid demo terms');
    const termIds=new Set(),termNames=new Set();
    for(const term of db.terms){
      if(!term||typeof term!=='object'||!['id','name','definition','docId'].every(k=>typeof term[k]==='string'))throw Error('Invalid demo term');
      if(!term.id.trim()||!term.name.trim()||!term.definition.trim())throw Error('Incomplete demo term');
      if(term.aliases!==undefined&&(!Array.isArray(term.aliases)||term.aliases.some(a=>typeof a!=='string')))throw Error('Invalid demo term aliases');
      if(['topic','example','updatedAt'].some(k=>term[k]!==undefined&&typeof term[k]!=='string'))throw Error('Invalid demo term field');
      if(term.updatedAt!==undefined&&!Number.isFinite(Date.parse(term.updatedAt)))throw Error('Invalid demo term timestamp');
      if(termIds.has(term.id))throw Error('Duplicate demo term id: '+term.id);
      const key=term.name.trim().toLowerCase();
      if(termNames.has(key))throw Error('Duplicate demo term name: '+term.name);
      termIds.add(term.id);termNames.add(key);
      if(term.docId&&!known.has('docs/'+term.docId+'.md')&&!known.has('docs/'+term.docId))throw Error('Missing demo term document: '+term.docId);
    }
  }
  for(const file of docs){
    const raw=await readFile(path.join(root,file),'utf8');
    if(file.endsWith('.json'))JSON.parse(raw);
    for(const m of raw.matchAll(/\[\[([\w/-]+)\]\]/g)){
      if(!known.has('docs/'+m[1]+'.md'))throw Error('Broken demo wiki link: '+m[1]+' in '+file);
    }
    for(const m of raw.matchAll(/\/api\/media\/([0-9a-f-]+)/g))if(!ids.has(m[1]))throw Error('Missing media reference: '+file);
    for(const m of raw.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){
      const href=m[1];if(href.startsWith('/api/media/')||href.startsWith('#'))continue;
      if(/^[a-z]+:/i.test(href))throw Error('Demo must be self-contained: '+href);
      const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),href.split('#')[0]));
      if(!known.has(target))throw Error('Broken demo link: '+href+' in '+file);
    }
  }
  return files;
}

async function assertEmpty(root){
  let entries;
  try{entries=await readdir(root,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return;throw e;}
  for(const entry of entries){
    if(entry.name==='.gitkeep'&&entry.isFile())continue;
    // CLI reference material is not application content and is never replaced.
    if(entry.name==='AGENTS.md'&&entry.isFile())continue;
    if(entry.name==='.atlas'&&entry.isDirectory())continue;
    if(entry.name==='db.json'&&entry.isFile()){
      const db=JSON.parse(await readFile(path.join(root,entry.name),'utf8'));
      if(db.terms?.length||!['assets','folders','comments'].every(k=>Array.isArray(db[k])&&db[k].length===0))throw Error('Library is not empty');
    }else if(['docs','uploads','history'].includes(entry.name)&&entry.isDirectory()){
      if((await readdir(path.join(root,entry.name))).length)throw Error('Library is not empty');
    }else throw Error('Library contains existing files: '+entry.name);
  }
}

export async function seedDemo(root,sample=demoRoot){
  // Validate before touching the destination. Run with the app stopped.
  const files=await validateDemo(sample);
  await assertEmpty(root);
  await mkdir(root,{recursive:true});
  const written=[],createdDirs=new Set();
  const pendingDb=path.join(root,'.seed-'+randomUUID()+'.json');
  try{
    for(const file of files.filter(f=>f!=='db.json')){
      const dest=path.join(root,file);
      let dir=root;
      for(const part of file.split('/').slice(0,-1)){
        dir=path.join(dir,part);
        try{await mkdir(dir);createdDirs.add(dir);}catch(e){if(e.code!=='EEXIST')throw e;}
      }
      await copyFile(path.join(sample,file),dest,constants.COPYFILE_EXCL);written.push(dest);
    }
    await writeFile(pendingDb,await readFile(path.join(sample,'db.json')),{flag:'wx'});
    await rename(pendingDb,path.join(root,'db.json'));
  }catch(e){
    for(const file of written)await rm(file,{force:true});
    // Remove only directories created here, and only if they are still empty.
    for(const dir of [...createdDirs].reverse())await rmdir(dir).catch(()=>{});
    throw e;
  }finally{await rm(pendingDb,{force:true});}
}

function mergeBundledTerms(db, bundledTerms) {
  if (!Array.isArray(bundledTerms) || !bundledTerms.length) return false;
  const existing = Array.isArray(db.terms) ? db.terms : [];
  const seenIds = new Set(existing.map(item => item.id));
  const seenNames = new Set(existing.map(item => typeof item?.name === 'string' ? item.name.trim().toLowerCase() : ''));
  const next = [...existing];
  let changed = false;
  for (const term of bundledTerms) {
    const key = term.name.trim().toLowerCase();
    if (seenIds.has(term.id) || seenNames.has(key)) continue;
    seenIds.add(term.id);
    seenNames.add(key);
    next.push(term);
    changed = true;
  }
  if (changed) db.terms = next;
  return changed;
}

// Called only for the registered Example while its project lock is held.
export async function updateExample(root, sample = demoRoot, edition = 0) {
  if (edition >= 6) return;
  async function atomicWrite(file, bytes, replace) {
    const temp = path.join(path.dirname(file), '.example-' + randomUUID() + '.tmp');
    try {
      await writeFile(temp, bytes, {flag:'wx'});
      if (replace) await rename(temp, file);
      else await link(temp, file);
    } finally { await rm(temp, {force:true}); }
  }
  async function existing(file) {
    const info = await lstat(file).catch(error => {if (error.code !== 'ENOENT') throw error;});
    if (info && !info.isFile()) throw Error('Expected a regular Example file: ' + file);
    return !!info;
  }
  const files = await validateDemo(sample);
  const bundled = JSON.parse(await readFile(path.join(sample, 'db.json'), 'utf8'));
  const target = path.join(root, 'db.json');
  for (const dir of ['docs', 'uploads', 'history']) {
    if (!(await lstat(path.join(root, dir))).isDirectory()) throw Error('Invalid Example directory: ' + dir);
  }
  if (!(await lstat(target)).isFile()) throw Error('Invalid Example database');
  const db = JSON.parse(await readFile(target, 'utf8'));
  let dbChanged = false;
  if (edition === 0) {
    const pages = files.filter(file => file === 'docs/start/file-viewers.md' || file.startsWith('docs/viewers/'));
    const required = new Set();
    for (const page of pages) {
      const raw = await readFile(path.join(sample, page), 'utf8');
      for (const match of raw.matchAll(/\/api\/media\/([0-9a-f-]{36})/g)) required.add(match[1]);
    }
    for (const asset of bundled.assets.filter(item => required.has(item.id))) {
      if (db.assets.some(item => item.id === asset.id)) continue;
      const file = path.join(root, 'uploads', asset.storedName);
      const bytes = await readFile(path.join(sample, 'uploads', asset.storedName));
      if (await existing(file)) {
        if (!(await readFile(file)).equals(bytes)) throw Error('Conflicting Example upload: ' + asset.filename);
      } else await atomicWrite(file, bytes, false);
      db.assets.push(asset);
      dbChanged = true;
    }
    for (const name of ['start', 'viewers']) {
      const dir = path.join(root, 'docs', name);
      await mkdir(dir).catch(error => {if (error.code !== 'EEXIST') throw error;});
      if (!(await lstat(dir)).isDirectory()) throw Error('Invalid Example folder: ' + name);
      if (!db.folders.some(item => item.path === name)) {
        db.folders.push(bundled.folders.find(item => item.path === name));
        dbChanged = true;
      }
    }
    for (const page of pages) {
      const dest = path.join(root, page);
      if (!await existing(dest)) await atomicWrite(dest, await readFile(path.join(sample, page)), false);
    }
    const welcome = path.join(root, 'docs/start/welcome.md');
    if (await existing(welcome)) {
      const current = await readFile(welcome, 'utf8');
      const next = (await readFile(path.join(sample, 'docs/start/welcome.md'), 'utf8')).replaceAll('\r\n','\n');
      const old = next.replace(/## Try the file viewers\n[^\n]+\n\n/, '');
      if (current.replaceAll('\r\n','\n') === old) {
        await atomicWrite(welcome, current.includes('\r\n') ? next.replaceAll('\n','\r\n') : next, true);
      }
    }
  } else if (edition === 1) {
    const folder = path.join(root, 'docs/viewers');
    await mkdir(folder, {recursive:true});
    if (!(await lstat(folder)).isDirectory()) throw Error('Invalid Example viewers folder');
    const page = 'docs/viewers/aws-architecture.md';
    const staged = path.join(folder, '.example-' + randomUUID() + '.tmp');
    try {
      await copyFile(path.join(sample, page), staged);
      await link(staged, path.join(root, page)).catch(error => {if (error.code !== 'EEXIST') throw error;});
    } finally { await rm(staged, {force:true}); }
  }
  const start = path.join(root, 'docs/start');
  await mkdir(start).catch(error => {if (error.code !== 'EEXIST') throw error;});
  if (!(await lstat(start)).isDirectory()) throw Error('Invalid Example start folder');
  const smart = path.join(start, 'smart-table.md');
  if (!await existing(smart)) await atomicWrite(smart, await readFile(path.join(sample,'docs/start/smart-table.md')), false);
  if (edition === 5) return;
  const table = path.join(start, 'expandable-table.md');
  if (!await existing(table)) await atomicWrite(table, await readFile(path.join(sample, 'docs/start/expandable-table.md')), false);
  if (edition === 4) return;
  const charts = path.join(start, 'charts.md');
  if (!await existing(charts)) await atomicWrite(charts, await readFile(path.join(sample, 'docs/start/charts.md')), false);
  if (edition < 3 && mergeBundledTerms(db, bundled.terms)) dbChanged = true;
  if (dbChanged) await atomicWrite(target, JSON.stringify(db, null, 2) + '\n', true);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=path.resolve(process.env.DATA_DIR||path.join(process.cwd(),'..','data'));
  try{await seedDemo(root);console.log('[Atlas Docs] Little Café demo loaded:',root);}
  catch(e){console.error('[Atlas Docs] Demo not loaded:',e.message,'\nUse an empty DATA_DIR and stop the app before seeding.');process.exitCode=1;}
}
