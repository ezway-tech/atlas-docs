import {trashDocument,trashFolder} from './trash';
import {projectIgnore} from '../library/project-ignore.mjs';
import {MAX_FOLDER_DEPTH} from '../library/folder-depth.mjs';
import {countDocsTree as traverse} from '../library/summarize.mjs';
import path from 'node:path';
import {mkdir,readFile,readdir,writeFile,rename,stat,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {JSONFilePreset} from 'lowdb/node';
import matter from 'gray-matter';
import {extractHeadings} from './headings';
import type {AssetSource,DB,DocInfo,DocKind,Folder,Settings} from './types';
import {folderIconId} from './folder-icons';
import {cleanKeymap} from './keymap';
import {sanitizeAppearance} from './ui-appearance-tokens';
import {AppError} from './i18n/errors';
import {compareText} from './i18n/format';
import {DEFAULT_LOCALE,type Locale} from './i18n/locales';
import {DATA_ROOT} from './data-root';
import {recoverInterruptedImport} from './import-journal';
import {effectiveBackupLimits} from './backup-policy';
import {effectiveHistoryLimits,selectHistoryPrune,HISTORY_DEFAULTS} from './history-policy';
import {ensureLibraryPrepared} from './runtime-prepare';
import {isManagerMode} from './library-capabilities';
export const ROOT=DATA_ROOT;
export const docsRoot=path.join(ROOT,'docs');
export const uploadsRoot=path.join(ROOT,'uploads');
export const historyRoot=path.join(ROOT,'history');
export const HISTORY_LIMITS=HISTORY_DEFAULTS;
export type HistoryReason='edit'|'restore';
export const REV_FILE=/^\d{4}-\d{2}-\d{2}T[\w-]+_[0-9a-f-]{36}\.md$/;
const DEFAULT_SIDEBAR_SECTIONS:NonNullable<Settings['sidebarSectionOrder']>=['hidden','pinned','topics'];
export function normalizeSidebarSectionOrder(value:unknown):NonNullable<Settings['sidebarSectionOrder']>{
  const allowed=new Set(['hidden','pinned','topics']);
  const next=Array.isArray(value)?value.filter((x):x is 'hidden'|'pinned'|'topics'=>allowed.has(String(x))):[];
  for(const id of DEFAULT_SIDEBAR_SECTIONS)if(!next.includes(id))next.push(id);
  return next;
}
export const defaults:Settings={theme:'system',leftWidth:265,rightWidth:335,pinnedFolders:[],hiddenFolders:[],sidebarSectionOrder:DEFAULT_SIDEBAR_SECTIONS,keymap:{}};
const initial:DB={schemaVersion:1,assets:[],folders:[],comments:[],navigationOrder:{},settings:defaults};
let singleton:ReturnType<typeof JSONFilePreset<DB>>|undefined;let serial:Promise<unknown>=Promise.resolve();
let libraryTail:Promise<unknown>=Promise.resolve();
const docLocks=new Map<string,Promise<unknown>>();
const activeTemps=new Set<string>();
let shuttingDown=false;
let inflightLibraryOps=0;
export function beginShutdown(){shuttingDown=true;}
export function cancelShutdown(){shuttingDown=false;}
export function isShuttingDown(){return shuttingDown;}
export function inflightLibraryOpCount(){return inflightLibraryOps;}
/** Wait for admitted library writes to finish. Always races against timeoutMs (never hangs on a stuck tail). */
export async function drainLibraryWrites({timeoutMs=8000}={}):Promise<{ok:boolean}>{
  const deadline=Date.now()+timeoutMs;
  const settle=()=>Promise.all([
    serial.catch(()=>{}),
    libraryTail.catch(()=>{}),
    ...[...docLocks.values()].map(p=>p.catch(()=>{})),
  ]);
  while(Date.now()<=deadline){
    const remaining=Math.max(1,deadline-Date.now());
    const tick=Math.min(50,remaining);
    await Promise.race([
      settle().then(()=>'settled' as const),
      new Promise<'tick'>(resolve=>setTimeout(()=>resolve('tick'),tick)),
    ]);
    if(inflightLibraryOps===0&&activeTemps.size===0){
      await Promise.resolve();
      if(inflightLibraryOps===0&&activeTemps.size===0)return {ok:true};
    }
    if(Date.now()>=deadline)break;
  }
  return {ok:inflightLibraryOps===0&&activeTemps.size===0};
}
export function withLibraryLock<T>(fn:()=>Promise<T>):Promise<T>{
  if(shuttingDown)return Promise.reject(new AppError('errors.library.staleRuntime',409));
  inflightLibraryOps++;
  const run=libraryTail.then(fn,fn).finally(()=>{inflightLibraryOps=Math.max(0,inflightLibraryOps-1);});
  libraryTail=run.then(()=>undefined,()=>undefined);
  return run;
}
export function listActiveTemps(){return [...activeTemps];}
function withDocLock<T>(id:string,fn:()=>Promise<T>):Promise<T>{const prev=docLocks.get(id)||Promise.resolve();const next=prev.catch(()=>{}).then(fn);docLocks.set(id,next);return next;}
async function db(){if(isManagerMode())throw new AppError('errors.library.required',409);if(!singleton)singleton=(async()=>{const project=await ensureLibraryPrepared();if(project.readOnly)throw Error("This folder is read only.");if(project.folderMode)return JSONFilePreset<DB>(path.join(ROOT,'db.json'),structuredClone(initial));await mkdir(ROOT,{recursive:true});await recoverInterruptedImport();return JSONFilePreset<DB>(path.join(ROOT,'db.json'),structuredClone(initial));})();return singleton;}
function assetSource(value:unknown):AssetSource{return value==='paste'||value==='edit'?value:'upload';}
function fill(d:DB){d.assets||=[];for(const asset of d.assets)asset.source=assetSource(asset.source);d.comments||=[];d.folders||=[];d.navigationOrder||={};const appearance=sanitizeAppearance(d.settings?.appearance);const theme=d.settings?.theme==='light'||d.settings?.theme==='dark'||d.settings?.theme==='system'?d.settings.theme:defaults.theme;d.settings={...defaults,...d.settings,theme,...(appearance?{appearance}:{}),keymap:cleanKeymap(d.settings?.keymap),sidebarSectionOrder:normalizeSidebarSectionOrder(d.settings?.sidebarSectionOrder),pinnedFolders:Array.isArray(d.settings?.pinnedFolders)?d.settings.pinnedFolders:[],hiddenFolders:Array.isArray(d.settings?.hiddenFolders)?d.settings.hiddenFolders:[]};if(!appearance)delete d.settings.appearance;d.settings.history=effectiveHistoryLimits(d.settings);d.settings.backup=effectiveBackupLimits(d.settings);return d;}
export async function readDB(){await serial.catch(()=>{});const x=await db();await x.read();return structuredClone(fill(x.data));}
/** writeDB stays available for ops already admitted via withLibraryLock during shutdown drain. */
export function writeDB<T>(fn:(d:DB)=>T|Promise<T>):Promise<T>{
  const task=serial.catch(()=>{}).then(async()=>{const x=await db();await x.read();x.data=fill(x.data);const ret=await fn(x.data);await x.write();return ret;});serial=task;return task;
}
export function safeFolder(id:string){if(!/^[a-z0-9][a-z0-9_ /-]*$/.test(id)||id.split('/').length>MAX_FOLDER_DEPTH||id.split('/').some(x=>!x||x==='..'))throw new AppError('errors.folder.pathInvalid');return id;}
export function safeDoc(id:string){if(!/^[a-z0-9][a-z0-9_ /-]*(\.(yml|yaml|sql|json))?$/.test(id)||id.split('/').length<2||id.split('/').length>MAX_FOLDER_DEPTH+1||id.split('/').some(x=>!x||x==='..'))throw new AppError('errors.doc.pathInvalid');return id;}
export function docKind(id:string):DocKind{if(/\.ya?ml$/i.test(id))return 'yaml';if(/\.sql$/i.test(id))return 'sql';if(/\.json$/i.test(id))return 'json';return 'md';}
export const folderFile=(f:string)=>path.join(docsRoot,...safeFolder(f).split('/'));
export const docFile=(f:string)=>{const id=safeDoc(f);return path.join(docsRoot,...id.split('/'))+(docKind(id)==='md'?'.md':'');};
export const slug=(title:string)=>title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)||'untitled';
/** Display title when db.json has no folder entry: keep the path basename as-is. */
export function folderTitleFromSlug(pathOrSegment:string){
 return String(pathOrSegment||'').split('/').filter(Boolean).at(-1)||String(pathOrSegment||'')||'untitled';
}
export function contentHash(raw:string){return createHash('sha256').update(raw,'utf8').digest('hex');}
export async function requireVisibleDoc(id:string){
 safeDoc(id);
 if((await projectIgnore(ROOT)).document(id))throw new AppError('errors.doc.notFound',404);
}
export async function requireVisibleFolder(id:string){
 safeFolder(id);
 if((await projectIgnore(ROOT)).matches('docs/'+id,true))throw new AppError('errors.folder.notFound',404);
}
function markdownParts(raw:string){
  if(/^---\r?\n/.test(raw)){
    try{return matter(raw);}catch{/* Preserve malformed front matter as editable text. */}
  }
  return {data:{} as Record<string,unknown>,content:raw};
}
export function strip(raw:string){return markdownParts(raw).content;}
export function mapDoc(id:string,raw:string,updatedAt:string):DocInfo{const kind=docKind(id),category=id.split('/').slice(0,-1).join('/');if(kind!=='md'){const file=id.split('/').at(-1)||id;return {id,kind,title:file.replace(/\.(ya?ml|sql|json)$/i,''),description:'',category,order:999,updatedAt,text:raw.slice(0,50000),headings:[],content:raw,raw};}const parsed=markdownParts(raw),body=parsed.content;return {id,kind,title:String(parsed.data.title||id.split('/').at(-1)),description:String(parsed.data.description||''),category,order:Number(parsed.data.order??999),updatedAt,text:body.replace(/[`#>*|_]/g,' ').slice(0,50000),headings:extractHeadings(raw),content:body,raw};}
const mirror=(id:string)=>path.join(historyRoot,'observed',...safeDoc(id).split('/'))+'.md';
const metaFile=(md:string)=>md.replace(/\.md$/i,'.json');
function historyDir(id:string){return path.join(historyRoot,...safeDoc(id).split('/'));}
export async function revision(id:string,raw:string,reason:HistoryReason='edit'){const dir=historyDir(id);await mkdir(dir,{recursive:true});const capturedAt=new Date().toISOString();const name=capturedAt.replace(/[:.]/g,'-')+'_'+crypto.randomUUID()+'.md';const file=path.join(dir,name);await writeFile(file,raw,{flag:'wx'});try{await writeFile(metaFile(file),JSON.stringify({capturedAt,reason}));}catch(e){await rm(file,{force:true});throw e;}return name;}
export async function observe(id:string,raw:string){const location=mirror(id);await mkdir(path.dirname(location),{recursive:true});let old:string|undefined;try{old=await readFile(location,'utf8');}catch{}if(old!==raw)await writeFile(location,raw);}
export async function pinnedVersion(file:string){
 try{return JSON.parse(await readFile(metaFile(file),'utf8')).pinned===true;}
 catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e;}
}
export function pinVersion(id:string,name:string,pinned:boolean){
 return withLibraryLock(async()=>{
  await requireVisibleDoc(id);
  if(!REV_FILE.test(name))throw new AppError('errors.doc.notFound');
  const file=path.join(historyDir(id),name);
  await stat(file);
  const meta=metaFile(file),tmp=meta+'.'+crypto.randomUUID()+'.tmp';
  const data=JSON.parse(await readFile(meta,'utf8').catch(e=>{if(e.code==='ENOENT')return '{}';throw e;}));
  await writeFile(tmp,JSON.stringify({...data,pinned}),{flag:'wx'});
  await rename(tmp,meta);
  return {pinned};
 });
}
async function revisionSizes(id:string){const dir=historyDir(id);let names:string[];try{names=await readdir(dir);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}const versions=names.filter(n=>REV_FILE.test(n)).sort().reverse();return Promise.all(versions.map(async name=>{try{return {name,pinned:await pinnedVersion(path.join(dir,name)),size:(await stat(path.join(dir,name))).size};}catch{return {name,size:0,pinned:true};}}));}
async function pruneHistory(id:string,protect?:string){const limits=effectiveHistoryLimits((await readDB()).settings);const plan=selectHistoryPrune(await revisionSizes(id),limits,protect);const dir=historyDir(id);for(const name of plan.remove){await rm(path.join(dir,name),{force:true});await rm(metaFile(path.join(dir,name)),{force:true});}}
export async function historyOverLimit(override?:{maxCount:number;maxBytes:number}){const rules=await projectIgnore(ROOT);const limits=override??effectiveHistoryLimits((await readDB()).settings);const docs:{id:string;count:number;bytes:number;remove:number;removeBytes:number;overCount:number;overBytes:number}[]=[];async function walk(dir:string,prefix:string){let entries;try{entries=await readdir(dir,{withFileTypes:true});}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}const revs=entries.filter(e=>e.isFile()&&!e.isSymbolicLink()&&REV_FILE.test(e.name)).map(e=>e.name).sort().reverse();if(revs.length&&prefix&&!rules.document(prefix)){const sizes=await Promise.all(revs.map(async name=>({name,pinned:await pinnedVersion(path.join(dir,name)),size:(await stat(path.join(dir,name))).size})));const total=sizes.reduce((sum,item)=>sum+item.size,0);const plan=selectHistoryPrune(sizes,limits);const removed=new Set(plan.remove);const removeBytes=sizes.reduce((sum,item)=>sum+(removed.has(item.name)?item.size:0),0);if(plan.remove.length||plan.overCount||plan.overBytes)docs.push({id:prefix,count:revs.length,bytes:total,remove:plan.remove.length,removeBytes,overCount:plan.overCount,overBytes:plan.overBytes});}for(const entry of entries){if(!entry.isDirectory()||entry.isSymbolicLink()||entry.name.startsWith('.'))continue;if(!prefix&&entry.name==='observed')continue;const key=prefix?prefix+'/'+entry.name:entry.name;if(!rules.matches('docs/'+key,true))await walk(path.join(dir,entry.name),key);}}await walk(historyRoot,'');return {limits,docs};}
type Slot={mtimeMs:number;size:number;doc:DocInfo};
type Catalog={map:Map<string,Slot>;version:number;skipped:boolean};
let slots=new Map<string,Slot>(),version=0,epoch=0,flight:Promise<Catalog>|null=null,flightEpoch=-1;
let folderEpoch=0,folderFlight:Promise<Folder[]>|null=null,folderFlightEpoch=-1;
export function libraryVersion(){return version;}
export function invalidateLibrary(){slots=new Map();version++;epoch++;folderEpoch++;}
function expireDoc(id:string){slots.delete(id);version++;epoch++;}
function expireFolders(){folderEpoch++;}
async function scanDocs(gen:number){const rules=await projectIgnore(ROOT);const {files}=await traverse(docsRoot,'',1,[],[],rules);if(gen!==epoch)return {map:new Map<string,Slot>(),changed:false,skipped:false};const prev=slots,next=new Map<string,Slot>(),flag={changed:files.length!==prev.size};
 await Promise.all(files.map(async id=>{if(gen!==epoch)return;const filename=docFile(id);let info;try{info=await stat(filename);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}if(gen!==epoch)return;const old=prev.get(id);if(old&&old.mtimeMs===info.mtimeMs&&old.size===info.size){next.set(id,old);return;}flag.changed=true;let raw;try{raw=await readFile(filename,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}if(gen!==epoch)return;next.set(id,{mtimeMs:info.mtimeMs,size:info.size,doc:mapDoc(id,raw,info.mtime.toISOString())});}));
 return {map:next,changed:flag.changed,skipped:rules.skipped};}
function loadCatalog():Promise<Catalog>{if(flight&&flightEpoch===epoch)return flight;const gen=epoch;flightEpoch=gen;const run=scanDocs(gen).then(result=>{if(gen!==epoch)return loadCatalog();slots=result.map;if(result.changed)version++;return {map:slots,version,skipped:result.skipped};}).finally(()=>{if(flight===run)flight=null;});flight=run;return run;}
async function loadFolders():Promise<Folder[]>{if(folderFlight&&folderFlightEpoch===folderEpoch)return folderFlight;const gen=folderEpoch;folderFlightEpoch=gen;let run!:Promise<Folder[]>;run=(async():Promise<Folder[]>=>{const [tree,data]=await Promise.all([traverse(docsRoot),readDB()]);if(gen!==folderEpoch)return loadFolders();return tree.folders.map(key=>{const old=data.folders.find(x=>x.path===key);const title=old?.title||folderTitleFromSlug(key);return {path:key,title,imageId:old?.imageId||null,icon:folderIconId(old?.icon),depth:key.split('/').length};});})().finally(()=>{if(folderFlight===run)folderFlight=null;});folderFlight=run;return run;}
export async function readLibrary(){const {map,version:rev,skipped}=await loadCatalog();return {docs:[...map.values()].map(slot=>slot.doc),version:rev,skipped};}
function publish(doc:DocInfo){const {content:_c,raw:_r,...summary}=doc;return summary;}
export async function listDocs(locale?:Locale){const {map}=await loadCatalog();const {docTitles:titles,navigationOrder}=await readDB();const docs=[...map.values()].map(slot=>({...publish(slot.doc),title:titles?.[slot.doc.id]??slot.doc.title}));if(!locale)return docs;return sortCatalog(docs,'docs',navigationOrder,locale);}
export async function getDoc(id:string){safeDoc(id);const {map}=await loadCatalog();const doc=map.get(id)?.doc;return doc?{...doc,version:contentHash(doc.raw||''),title:(await readDB()).docTitles?.[id]??doc.title}:null;}
function starter(kind:DocKind,title:string){if(kind==='yaml')return `openapi: 3.0.3\ninfo:\n  title: ${JSON.stringify(title)}\n  version: "1.0.0"\npaths:\n  /example:\n    get:\n      summary: Ví dụ\n      responses:\n        "200":\n          description: OK\n`;if(kind==='sql'){const table=/^[a-z][a-z0-9_]*$/.test(slug(title).replace(/-/g,'_'))?slug(title).replace(/-/g,'_'):'example';return `CREATE TABLE ${table} (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);\n`;}if(kind==='json')return `{\n  "name": ${JSON.stringify(title)},\n  "version": "1.0.0"\n}\n`;return `---\ntitle: ${JSON.stringify(title)}\ndescription: ""\n---\n\n# ${title}\n`;}
const kindExt:Record<Exclude<DocKind,'md'>,string>={yaml:'.yml',sql:'.sql',json:'.json'};
export async function createDoc(folder:string,title:string,kind:DocKind='md'){return withLibraryLock(async()=>{safeFolder(folder);const base=slug(title);const id=folder+'/'+(kind==='md'?base:base+kindExt[kind]);await requireVisibleDoc(id);const file=docFile(id);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,starter(kind,title),{flag:'wx'});expireDoc(id);return getDoc(id);});}
export async function saveDoc(id:string,raw:string,reason:HistoryReason='edit',baseHash?:string){return withLibraryLock(()=>withDocLock(id,async()=>{if(raw.length>1_500_000)throw new AppError('errors.doc.tooLarge');const old=await getDoc(id);if(!old)throw new AppError('errors.doc.notFound');if(baseHash!==undefined&&contentHash(old.raw||'')!==baseHash)throw new AppError('errors.doc.changed',409);if(old.raw===raw)return old;const revName=await revision(id,old.raw||'',reason);const file=docFile(id),tmp=file+'.'+crypto.randomUUID()+'.tmp';activeTemps.add(tmp);try{await writeFile(tmp,raw);await rename(tmp,file);}catch(e){await rm(path.join(historyDir(id),revName),{force:true});await rm(metaFile(path.join(historyDir(id),revName)),{force:true});await rm(tmp,{force:true}).catch(()=>{});throw e;}finally{activeTemps.delete(tmp);}await observe(id,raw);await pruneHistory(id,reason==='restore'?revName:undefined);expireDoc(id);return getDoc(id);}));}
export async function deleteDoc(id:string){return withLibraryLock(async()=>{await requireVisibleDoc(id);const file=docFile(id);try{await stat(file);}catch{throw new AppError('errors.doc.notFound');}await trashDocument(id,d=>{if(d.docTitles)delete d.docTitles[id];d.settings.pinnedFolders=d.settings.pinnedFolders.filter(x=>x!=='doc:'+id);d.comments=d.comments.filter(x=>x.docId!==id);for(const key of Object.keys(d.navigationOrder))d.navigationOrder[key]=d.navigationOrder[key].filter(x=>x!==id&&x!=='doc:'+id);return {ok:true};});await rm(mirror(id),{force:true}).catch(()=>{});expireDoc(id);return {ok:true};});}
export async function listFolders(locale?:Locale){const folders=await loadFolders();if(!locale)return folders;const orders=(await readDB()).navigationOrder;return sortCatalog(folders,'folders',orders,locale);}
function cleanIcon(icon:unknown){if(icon==null||icon==='')return null;const id=folderIconId(icon);if(!id)throw new AppError('errors.icon.invalid');return id;}
export async function createFolder(parent:string,title:string,imageId:string|null,icon:unknown=null){return withLibraryLock(async()=>{if(parent)safeFolder(parent);const id=(parent?parent+'/':'')+slug(title);await requireVisibleFolder(id);const all=await listFolders();if(all.some(f=>f.path===id))throw new AppError('errors.folder.exists');const mark=cleanIcon(icon);const dir=folderFile(id);await mkdir(dir);try{await writeDB(x=>{x.folders.push({path:id,title,imageId,icon:mark});});}catch(e){await rm(dir,{recursive:true,force:true}).catch(()=>{});throw e;}expireFolders();return id;});}
export async function updateFolder(id:string,title:string,imageId:string|null,icon:unknown=null){return withLibraryLock(async()=>{await requireVisibleFolder(id);await stat(folderFile(id));const mark=cleanIcon(icon);const saved=await writeDB(db=>{let f=db.folders.find(x=>x.path===id);if(!f){f={path:id,title,imageId,icon:mark};db.folders.push(f);}else{f.title=title;f.imageId=imageId;f.icon=mark;}return f;});expireFolders();return saved;});}
export async function deleteFolder(id:string){return withLibraryLock(async()=>{await requireVisibleFolder(id);const dir=folderFile(id);let names:string[];try{names=await readdir(dir);}catch{throw new AppError('errors.folder.notFound');}if(names.length)throw new AppError('errors.folder.notEmpty');await trashFolder(id,d=>{d.folders=d.folders.filter(f=>f.path!==id&&!f.path.startsWith(id+'/'));d.settings.pinnedFolders=d.settings.pinnedFolders.filter(x=>x!==id&&!x.startsWith(id+'/'));d.settings.hiddenFolders=d.settings.hiddenFolders.filter(x=>x!==id&&!x.startsWith(id+'/'));for(const key of Object.keys(d.navigationOrder)){if(key===`docs:${id}`||key===`folders:${id}`||key.startsWith(`docs:${id}/`)||key.startsWith(`folders:${id}/`))delete d.navigationOrder[key];else d.navigationOrder[key]=d.navigationOrder[key].filter(x=>x!==id&&!x.startsWith(id+'/'));}return {ok:true};});expireFolders();return {ok:true};});}
export function sorted<T extends {id?:string;path?:string;title:string;order?:number}>(items:T[],prefs:string[]=[],locale:Locale=DEFAULT_LOCALE){const priority=new Map(prefs.map((v,i)=>[v,i]));return [...items].sort((a,b)=>(priority.get(a.path||a.id||'')??1e9)-(priority.get(b.path||b.id||'')??1e9)||(a.order??999)-(b.order??999)||compareText(locale,a.title,b.title));}
export function sortCatalog<T extends {id?:string;path?:string;title:string;order?:number}>(items:T[],kind:'docs'|'folders',orders:Record<string,string[]>,locale:Locale=DEFAULT_LOCALE){const byParent=new Map<string,T[]>();for(const item of items){const parent=kind==='docs'?(item.id||'').split('/').slice(0,-1).join('/'):(item.path||'').split('/').slice(0,-1).join('/');const list=byParent.get(parent)||[];list.push(item);byParent.set(parent,list);}const out:T[]=[];for(const [parent,group]of byParent)out.push(...sorted(group,orders[`${kind}:${parent}`]||[],locale));return out;}
