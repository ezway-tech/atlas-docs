import {trashTemp,trashAsset,visitTrashReferences} from './trash';
import {auditReferences} from './database-references';
import {lstat,readdir,readFile} from 'node:fs/promises';
import {projectIgnore} from '../library/project-ignore.mjs';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {ROOT,docsRoot,historyRoot,uploadsRoot,REV_FILE,listActiveTemps,listFolders,readDB,readLibrary,withLibraryLock} from './store';
import {invalidateStorageStats} from './storage-stats';
import {AppError} from './i18n/errors';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEMP=/\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/i;
const READS=8;

export type MediaUsage={folders:{path:string;title:string}[];docs:{id:string;title:string}[];comments:{id:string;docId:string}[];history:{docId:string;version:string}[];uncertain:boolean};
export type CleanupCandidate={id:string;kind:'asset'|'temp';group:'history'|'unreferenced'|'temp';size:number;mtimeMs:number;reason:string;filename?:string;recent?:boolean};
export type CleanupReport={metadata:string[];duplicates:string[][];empty:string[];broken:string[];largest:{name:string;size:number}[];scannedAt:string;uncertain:boolean;candidates:CleanupCandidate[];orphans:{name:string;bytes:number}[];missing:{id:string;filename:string}[]};

type Found={current:Set<string>;history:Map<string,{docId:string;version:string}[]>;uncertain:boolean};

function note(text:string,found:Found,onId:(id:string)=>void){
 const rx=/\/api\/media\/([^)\s"'<>]*)/g;let match:RegExpExecArray|null;
 while((match=rx.exec(text))){
  let token:string;try{token=decodeURIComponent(match[1].split('?')[0].split('#')[0]);}catch{found.uncertain=true;continue;}
  if(UUID.test(token))onId(token.toLowerCase());
  else found.uncertain=true;
 }
}

async function pool<T>(items:T[],fn:(item:T)=>Promise<void>){
 let index=0;async function worker(){while(index<items.length)await fn(items[index++]);}
 await Promise.all(Array.from({length:Math.min(READS,items.length)},()=>worker()));
}

async function historyFiles(rules:Awaited<ReturnType<typeof projectIgnore>>){
 const out:{abs:string;docId:string;version:string}[]=[];
 async function walk(dir:string,prefix:string){
  let entries;try{entries=await readdir(dir,{withFileTypes:true});}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}
  for(const entry of entries){
   if(entry.isSymbolicLink()||entry.name.startsWith('.'))continue;
   const abs=path.join(dir,entry.name);
   if(rules.libraryEntry(path.relative(ROOT,abs).split(path.sep).join('/'),entry.isDirectory()))continue;
   if(entry.isDirectory()){if(!prefix&&entry.name==='observed')continue;await walk(abs,prefix?prefix+'/'+entry.name:entry.name);}
   else if(entry.isFile()&&prefix&&REV_FILE.test(entry.name))out.push({abs,docId:prefix,version:entry.name});
  }
 }
 await walk(historyRoot,'');
 return out;
}

export async function collectReferences():Promise<Found>{
 const found:Found={current:new Set(),history:new Map(),uncertain:false};
 const [lib,db]=await Promise.all([readLibrary(),readDB()]);
 for(const doc of lib.docs)note(doc.raw||doc.content||'',found,id=>found.current.add(id));
 const protect=(id:string)=>found.current.add(id.toLowerCase());
 const scanText=(value:string)=>note(value,found,protect);
 for(const comment of db.comments){scanText(comment.content);if(comment.quote)scanText(comment.quote);}
 for(const term of db.terms??[]){scanText(term.definition);if(term.example)scanText(term.example);}
 // Ambiguous IDs or shared files make removing one record unsafe.
 if(new Set(db.assets.map(a=>a.id.toLowerCase())).size!==db.assets.length||
    new Set(db.assets.map(a=>a.storedName.toLowerCase())).size!==db.assets.length)found.uncertain=true;
 try{await visitTrashReferences(scanText,protect);}catch{found.uncertain=true;}
 for(const folder of db.folders)if(folder.imageId)found.current.add(folder.imageId.toLowerCase());
 let failed=false;
 const rules=await projectIgnore(ROOT);
 await pool(await historyFiles(rules),async file=>{
  try{const text=await readFile(file.abs,'utf8');note(text,found,id=>{const list=found.history.get(id)||[];list.push({docId:file.docId,version:file.version});found.history.set(id,list);});}
  catch{failed=true;}
 });
 // Excluded documents can still reference uploads. Never mark those uploads safe to delete.
 if(failed||lib.skipped||rules.skipped)found.uncertain=true;
 return found;
}

export async function mediaUsage(id:string):Promise<MediaUsage>{
 const key=id.toLowerCase();
 const [found,lib,db,rules]=await Promise.all([collectReferences(),readLibrary(),readDB(),projectIgnore(ROOT)]);
 return {
  folders:db.folders.filter(folder=>!rules.matches('docs/'+folder.path,true)&&folder.imageId?.toLowerCase()===key).map(folder=>({path:folder.path,title:folder.title})),
  docs:lib.docs.filter(doc=>(doc.raw||doc.content||'').toLowerCase().includes('/api/media/'+key)).map(doc=>({id:doc.id,title:doc.title})),
  comments:db.comments.filter(comment=>!rules.document(comment.docId)&&comment.content.toLowerCase().includes('/api/media/'+key)).map(comment=>({id:comment.id,docId:comment.docId})),
  history:found.history.get(key)||[],
  uncertain:found.uncertain,
 };
}

export async function referencedMedia(){
 const found=await collectReferences();
 const ids=new Set([...found.current,...found.history.keys()]);
 return {ids:[...ids],complete:!found.uncertain};
}

let preview:{at:string;rows:Map<string,CleanupCandidate&{storedName?:string;abs?:string}>}|null=null;

const drafts=new Map<string,number>();
export function protectDraft(ids:unknown){
 if(!Array.isArray(ids))throw new AppError('errors.cleanup.invalidIdList');
 const now=Date.now();
 for(const [id,until] of drafts)if(until<=now)drafts.delete(id);
 for(const id of ids)if(typeof id==='string'&&UUID.test(id))drafts.set(id.toLowerCase(),now+5*60000);
 return {ok:true};
}
async function diagnostics(found:Found){
 const [lib,db]=await Promise.all([readLibrary(),readDB()]);
 const assets=new Set(db.assets.map(a=>a.id.toLowerCase()));
 const broken=[...new Set([...found.current,...found.history.keys()])].filter(id=>!assets.has(id)).map(id=>'/api/media/'+id);
 const ids=new Set(lib.docs.map(d=>d.id));
 const largest=lib.docs.map(d=>({name:d.id,size:Buffer.byteLength(d.raw||d.content||'')}));
 for(const doc of lib.docs){
  const raw=(doc.content||'').replace(/\x60{3}[\s\S]*?\x60{3}/g,'');
  for(const m of raw.matchAll(/\[\[([^\]]+)\]\]|\]\(([^)\s]+)\)/g)){
   const href=(m[1]||m[2]).split(/[?#]/)[0];
   if(!href||/^[a-z]+:|^\/\//i.test(href)||(!m[1]&&!/\.md$|^\/docs\//i.test(href)))continue;
   let target:string;
   try{target=decodeURIComponent(href).replace(/\.md$/i,'');}catch{broken.push(doc.id+' → '+href);continue;}
   const rel=target.startsWith('/')?target.replace(/^\/(docs\/)?/,''):path.posix.join(path.posix.dirname(doc.id),target);
   if(!ids.has(target)&&!ids.has(rel))broken.push(doc.id+' → '+href);
  }
 }
 const empty:string[]=[];
 const folders=await listFolders();
 const metadata=auditReferences(db,ids,new Set(folders.map(f=>f.path)),!lib.skipped&&!found.uncertain);
 for(const f of folders){
  const dir=path.join(docsRoot,f.path);
  if(!(await lstat(dir)).isSymbolicLink()&&!(await readdir(dir)).length)empty.push(f.path);
 }
 const sizes=new Map<number,typeof db.assets>();
 for(const a of db.assets){
  if(path.basename(a.storedName)!==a.storedName){found.uncertain=true;continue;}
  const s=await lstat(path.join(uploadsRoot,a.storedName)).catch(()=>null);
  if(!s?.isFile())continue;
  largest.push({name:a.filename,size:s.size});
  if(s.size!==a.size)broken.push(a.filename+' ('+a.size+' B ≠ '+s.size+' B)');
  const group=sizes.get(s.size)||[];group.push(a);sizes.set(s.size,group);
 }
 const groups=new Map<string,string[]>();
 for(const group of sizes.values())if(group.length>1)for(const a of group){
  try{
   const hash=createHash('sha256');
   for await(const chunk of createReadStream(path.join(uploadsRoot,a.storedName)))hash.update(chunk);
   const key=hash.digest('hex'),names=groups.get(key)||[];
   names.push(a.filename);groups.set(key,names);
  }catch{found.uncertain=true;}
 }
 return {metadata,largest:largest.sort((a,b)=>b.size-a.size).slice(0,10),empty,broken,duplicates:[...groups.values()].filter(names=>names.length>1)};
}

export async function scanCleanup():Promise<CleanupReport>{
 const [found,db]=await Promise.all([collectReferences(),readDB()]);
 const health=await diagnostics(found);
 const rows=new Map<string,CleanupCandidate&{storedName?:string;abs?:string}>();
 const missing:{id:string;filename:string}[]=[];
 const known=new Set<string>();
 const recentCut=Date.now()-24*60*60*1000;
 for(const asset of db.assets){
  const id=asset.id.toLowerCase();
  known.add(asset.storedName);
  const abs=path.join(uploadsRoot,asset.storedName);
  let info;try{info=await lstat(abs);}catch{missing.push({id:asset.id,filename:asset.filename});continue;}
  if(info.isSymbolicLink()){found.uncertain=true;continue;}
  const current=found.current.has(id),history=found.history.has(id);
  if(current)continue;
  if(found.uncertain&&!history)continue;
  const group=history?'history':'unreferenced';
  const reason=group==='history'?'storage.cleanup.reason.usedInHistory':'storage.cleanup.reason.unreferencedMaybeKeep';
  rows.set(id,{id:asset.id,kind:'asset',group,size:info.size,mtimeMs:info.mtimeMs,reason,filename:asset.filename,recent:!(Date.parse(asset.createdAt)<recentCut)||(drafts.get(id)||0)>Date.now(),storedName:asset.storedName});
 }
 const orphans:{name:string;bytes:number}[]=[];
 let uploadNames:string[]=[];
 try{uploadNames=await readdir(uploadsRoot);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')found.uncertain=true;}
 for(const name of uploadNames){
  if(name.startsWith('.')||known.has(name))continue;
  const abs=path.join(uploadsRoot,name);
  let info;try{info=await lstat(abs);}catch{found.uncertain=true;continue;}
  if(info.isSymbolicLink()||!info.isFile()){found.uncertain=true;continue;}
  orphans.push({name,bytes:info.size});
 }
 const active=new Set(listActiveTemps().map(item=>path.resolve(item)));
 const rules=await projectIgnore(ROOT);
 if(!rules.matches('docs',true))await walkTemps(docsRoot,rules,async abs=>{
  if(active.has(path.resolve(abs)))return;
  const info=await lstat(abs);
  if(info.isSymbolicLink()||!info.isFile())return;
  const rel=path.relative(docsRoot,abs);
  if(rel.startsWith('..'))return;
  const id='temp:'+createHash('sha256').update(rel).digest('hex').slice(0,16);
  rows.set(id,{id,kind:'temp',group:'temp',size:info.size,mtimeMs:info.mtimeMs,reason:'storage.cleanup.reason.tempSaveEnded',abs});
 });
 const at=new Date().toISOString();
 preview={at,rows};
 if(found.uncertain)for(const [id,row] of rows)if(row.group==="unreferenced")rows.delete(id);
 const candidates=[...rows.values()].map(({storedName:_s,abs:_a,...item})=>item);
 return {...health,scannedAt:at,uncertain:found.uncertain,candidates,orphans,missing};
}

async function walkTemps(dir:string,rules:Awaited<ReturnType<typeof projectIgnore>>,fn:(abs:string)=>Promise<void>){
 let entries;try{entries=await readdir(dir,{withFileTypes:true});}catch{return;}
 for(const entry of entries){
  if(entry.isSymbolicLink()||entry.name.startsWith('.'))continue;
  const abs=path.join(dir,entry.name);
  if(rules.libraryEntry(path.relative(ROOT,abs).split(path.sep).join('/'),entry.isDirectory()))continue;
  if(entry.isDirectory())await walkTemps(abs,rules,fn);
  else if(entry.isFile()&&TEMP.test(entry.name))await fn(abs);
 }
}

export async function applyCleanup(scannedAt:string,ids:unknown){
 if(!preview||preview.at!==scannedAt)throw new AppError('errors.cleanup.previewStale');
 if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)throw new AppError('errors.cleanup.invalidIdList');
 const snapshot=preview;
 const chosen=ids as string[];
 return withLibraryLock(async()=>{
  if(snapshot!==preview)throw new AppError("errors.cleanup.previewStale");
  const found=await collectReferences();
  const db=await readDB();
  const deleted:string[]=[];
  const skipped:{id:string;reason:string}[]=[];
  const failed:{id:string;error:string}[]=[];
  const planned:{id:string;abs:string;assetId?:string;size:number}[]=[];
  const rules=await projectIgnore(ROOT);
  for(const id of chosen){
   const row=id.startsWith('temp:')?snapshot.rows.get(id):snapshot.rows.get(id.toLowerCase());
   if(!row){failed.push({id,error:'errors.cleanup.notInPreview'});continue;}
   if(row.group==='history'){skipped.push({id,reason:'storage.cleanup.reason.usedInHistory'});continue;}
   if(row.kind==='temp'){
    if(!row.abs||rules.libraryEntry(path.relative(ROOT,row.abs).split(path.sep).join("/"))||!TEMP.test(path.basename(row.abs))||path.relative(docsRoot,row.abs).startsWith('..')){failed.push({id,error:'errors.cleanup.tempInvalid'});continue;}
    if(listActiveTemps().some(item=>path.resolve(item)===path.resolve(row.abs!))){skipped.push({id,reason:'storage.cleanup.reason.tempInUse'});continue;}
    let info;try{info=await lstat(row.abs);}catch{failed.push({id,error:'errors.cleanup.fileGone'});continue;}
    if(info.isSymbolicLink()||info.size!==row.size||info.mtimeMs!==row.mtimeMs){skipped.push({id,reason:'storage.cleanup.reason.fileChanged'});continue;}
    planned.push({id,abs:row.abs,size:info.size});continue;
   }
   const asset=db.assets.find(item=>item.id.toLowerCase()===row.id.toLowerCase());
   if(!asset){failed.push({id,error:'errors.cleanup.recordGone'});continue;}
   const key=asset.id.toLowerCase();
   if((drafts.get(key)||0)>Date.now()||row.recent||asset.storedName!==row.storedName||found.current.has(key)||found.history.has(key)||found.uncertain){skipped.push({id,reason:found.history.has(key)&&!found.current.has(key)?'storage.cleanup.reason.usedInHistory':'storage.cleanup.reason.inUseOrUncertain'});continue;}
   const abs=path.join(uploadsRoot,asset.storedName);
   let info;try{info=await lstat(abs);}catch{failed.push({id,error:'errors.cleanup.fileGoneOnDisk'});continue;}
   if(info.isSymbolicLink()||info.size!==row.size||info.mtimeMs!==row.mtimeMs){skipped.push({id,reason:'storage.cleanup.reason.fileChanged'});continue;}
   planned.push({id:asset.id,abs,assetId:asset.id,size:info.size});
  }
  for(const item of planned){
   try{
    if(item.assetId)await trashAsset(db.assets.find(a=>a.id===item.assetId)!);
    else await trashTemp(item.abs);
    deleted.push(item.id);
   }catch(e){failed.push({id:item.id,error:(e as Error).message});}
  }
  const freedBytes=0; // Trash remains on disk until expiry.
  invalidateStorageStats();
  preview=null;
  return {deleted,skipped,failed,freedBytes};
 });
}
