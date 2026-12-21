import {mkdir,readFile,writeFile,readdir,rename,lstat,rm,copyFile,rmdir} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import type {Asset,DB} from './types';
import {AppError} from './i18n/errors';
import {ROOT,docsRoot,uploadsRoot,docFile,folderFile,historyRoot,REV_FILE,readDB,writeDB,withLibraryLock,invalidateLibrary,requireVisibleDoc,requireVisibleFolder} from './store';
import {invalidateStorageStats} from './storage-stats';

type Entry={kind:'doc'|'folder'|'asset'|'temp';name:string;asset?:Asset;folder?:DB['folders'][number];comments?:DB['comments'];title?:string;covers?:string[]};
const base=()=>path.join(ROOT,'.atlas-trash');
const conflict=()=>new AppError('maintenance.conflict',409);
async function info(file:string){
 const s=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
 if(s?.isSymbolicLink())throw conflict();
 return s;
}
async function checkParents(file:string){
 const rel=path.relative(ROOT,file);
 if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw conflict();
 let dir=ROOT;
 for(const part of rel.split(path.sep).slice(0,-1)){dir=path.join(dir,part);await info(dir);}
}
async function entries(){
 if(!await info(base()))return [];
 return (await readdir(base(),{withFileTypes:true})).filter(x=>x.isDirectory()&&/^[a-f0-9-]{36}$/.test(x.name));
}
export async function trashList(){
 const list=[];
 for(const item of await entries()){
  const dir=path.join(base(),item.name);
  if(!await info(path.join(dir,'payload')))continue;
  const {name,at,kind}=JSON.parse(await readFile(path.join(dir,'entry.json'),'utf8'));
  list.push({id:item.name,name,at,kind});
 }
 return list.sort((a,b)=>b.at-a.at);
}
// Restoring a document also restores its revisions and comments. A scan that
// cannot read any part of a recoverable entry must not authorize deletion.
export async function visitTrashReferences(text:(value:string)=>void, cover:(id:string)=>void){
 for(const item of await entries()){
  const dir=path.join(base(),item.name);
  async function read(name:string){
   const file=path.join(dir,name);
   if(!(await info(file))?.isFile())throw conflict();
   return readFile(file,'utf8');
  }
  if(!await info(path.join(dir,'payload')))continue;
  const entry:Entry=JSON.parse(await read('entry.json'));
  if(entry.kind==='folder'){
   if(entry.folder?.imageId)cover(entry.folder.imageId);
  }else if(entry.kind==='doc'){
   text(await read('payload'));
   for(const c of entry.comments??[]){text(c.content);if(c.quote)text(c.quote);}
   for(const name of await readdir(dir))if(REV_FILE.test(name))text(await read(name));
  }else if(entry.kind!=='asset'&&entry.kind!=='temp')throw conflict();
 }
}
export async function expireTrash(){
 for(const row of await trashList()){
  const dir=path.join(base(),row.id);
  if(row.at>0&&Date.now()-row.at>30*86400000&&await info(path.join(dir,'complete')))await rm(dir,{recursive:true});
 }
}
async function move(file:string,entry:Entry,update:(db:DB)=>void){
 await checkParents(file);
 const source=await info(file);
 if(!source||(entry.kind==='folder'?!source.isDirectory():!source.isFile()))throw conflict();
 await info(base());
 await mkdir(base(),{recursive:true});
 const dir=path.join(base(),randomUUID()),payload=path.join(dir,'payload');
 await mkdir(dir);
 await writeFile(path.join(dir,'entry.json'),JSON.stringify({...entry,at:Date.now()}));
 const revisions:string[]=[];
 const hist=path.join(historyRoot,entry.name);
 if(entry.kind==='doc'){
  await checkParents(path.join(hist,'x'));
  if(await info(hist))for(const name of await readdir(hist)){
   if(!REV_FILE.test(name.replace(/\.json$/,'.md')))continue;
   if(!(await info(path.join(hist,name)))?.isFile())throw conflict();
   revisions.push(name);
  }
 }
 const moved:string[]=[];
 try{
  await rename(file,payload);
  if(entry.kind==='folder'&&(await readdir(payload)).length)throw conflict();
  for(const name of revisions){await rename(path.join(hist,name),path.join(dir,name));moved.push(name);}
  if(entry.kind!=='temp')await writeDB(update);
 }catch(e){
  for(const name of moved)await rename(path.join(dir,name),path.join(hist,name));
  if(await info(payload)&&!await info(file))await rename(payload,file);
  if(!await info(payload))await rm(dir,{recursive:true,force:true});
  throw e;
 }
 await writeFile(path.join(dir,'complete'),'').catch(()=>{});
 invalidateLibrary();invalidateStorageStats();
}
export async function trashAsset(asset:Asset){
 const db=await readDB();
 if(path.basename(asset.storedName)!==asset.storedName||!asset.storedName.startsWith(asset.id+'.'))throw conflict();
 const covers=db.folders.filter(f=>f.imageId===asset.id).map(f=>f.path);
 await move(path.join(uploadsRoot,asset.storedName),{kind:'asset',asset,name:asset.filename,covers},d=>{
  d.assets=d.assets.filter(a=>a.id!==asset.id);
  for(const f of d.folders)if(f.imageId===asset.id)f.imageId=null;
 });
}
export const trashTemp=(file:string)=>move(file,{kind:'temp',name:path.relative(docsRoot,file)},()=>{});
export async function trashDocument(id:string,update:(db:DB)=>void){
 const db=await readDB();
 await move(docFile(id),{kind:'doc',name:id,title:db.docTitles?.[id],comments:db.comments.filter(c=>c.docId===id)},update);
}
export async function trashFolder(id:string,update:(db:DB)=>void){
 await move(folderFile(id),{kind:'folder',name:id,folder:(await readDB()).folders.find(f=>f.path===id)},update);
}
export function restoreTrash(id:string){
 return withLibraryLock(async()=>{
  if(!(await entries()).some(e=>e.name===id))throw conflict();
  const dir=path.join(base(),id),payload=path.join(dir,'payload');
  const e:Entry=JSON.parse(await readFile(path.join(dir,'entry.json'),'utf8'));
  let file:string;
  if(e.kind==='doc'){await requireVisibleDoc(e.name);file=docFile(e.name);}
  else if(e.kind==='folder'){await requireVisibleFolder(e.name);file=folderFile(e.name);}
  else if(e.kind==='asset'&&e.asset&&path.basename(e.asset.storedName)===e.asset.storedName&&e.asset.storedName.startsWith(e.asset.id+'.'))file=path.join(uploadsRoot,e.asset.storedName);
  else if(e.kind==='temp'&&/\.[a-f0-9-]{36}\.tmp$/i.test(e.name)&&!e.name.split(/[\\/]/).some(p=>!p||p.startsWith('.')))file=path.join(docsRoot,e.name);
  else throw conflict();
  await checkParents(file);
  if(await info(file)||!await info(payload)||!await info(path.dirname(file)))throw conflict();
  const created:string[]=[];
  try{
   if(e.kind==='folder')await mkdir(file);
   else await copyFile(payload,file,1);
   created.push(file);
   if(e.kind==='doc'){
    const hist=path.join(historyRoot,e.name);
    await checkParents(path.join(hist,'x'));
    await mkdir(hist,{recursive:true});
    for(const name of await readdir(dir))if(REV_FILE.test(name.replace(/\.json$/,'.md'))){
     const dest=path.join(hist,name);
     if(!(await info(path.join(dir,name)))?.isFile())throw conflict();
     await copyFile(path.join(dir,name),dest,1);created.push(dest);
    }
   }
   await writeDB(d=>{
    if(e.kind==='asset'&&e.asset){
     if(!d.assets.some(a=>a.id===e.asset!.id))d.assets.push(e.asset);
     for(const f of d.folders)if(!f.imageId&&e.covers?.includes(f.path))f.imageId=e.asset.id;
    }
    if(e.kind==='folder'&&e.folder&&!d.folders.some(f=>f.path===e.name))d.folders.push(e.folder);
    if(e.kind==='doc'){
     if(e.title)(d.docTitles??={})[e.name]=e.title;
     for(const c of e.comments||[])if(!d.comments.some(x=>x.id===c.id))d.comments.push(c);
    }
   });
  }catch(err){
   for(const dest of created.reverse())if(e.kind==='folder')await rmdir(dest);else await rm(dest);
   throw err;
  }
  invalidateLibrary();invalidateStorageStats();
  await rm(dir,{recursive:true});
  return {ok:true};
 });
}
