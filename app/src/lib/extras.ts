import {readdir,readFile,stat} from 'node:fs/promises';
import path from 'node:path/posix';
import fsPath from 'node:path';
import {pinnedVersion,historyRoot,listDocs,listFolders,readDB,readLibrary,writeDB,saveDoc,requireVisibleDoc,safeFolder,REV_FILE,withLibraryLock} from './store';
import type {DocInfo} from './types';
import {HttpError} from './http';
import {effectiveHistoryLimits} from './history-policy';
const PAGE=20;
export type HistoryItem={id:string;capturedAt:string;reason:'edit'|'restore'|null;sizeBytes:number};
export function capturedAtFromName(name:string){const prefix=name.split('_')[0]||'';const m=/^(\d{4}-\d{2}-\d{2}T)(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(prefix);return m?`${m[1]}${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`:prefix;}
async function readMeta(dir:string,name:string):Promise<{capturedAt:string;reason:'edit'|'restore'|null}>{try{const meta=JSON.parse(await readFile(fsPath.join(dir,name.replace(/\.md$/i,'.json')),'utf8'));const reason=meta.reason==='edit'||meta.reason==='restore'?meta.reason:null;const capturedAt=typeof meta.capturedAt==='string'?meta.capturedAt:capturedAtFromName(name);return{capturedAt,reason};}catch{return{capturedAt:capturedAtFromName(name),reason:null};}}
export async function history(id:string){await requireVisibleDoc(id);const dir=fsPath.join(historyRoot,...id.split('/'));let names:string[];try{names=await readdir(dir);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return[];throw e;}return names.filter(n=>REV_FILE.test(n)).sort().reverse();}
export async function historyDetail(id:string,cursor?:string|null){const versions=await history(id);const dir=fsPath.join(historyRoot,...id.split('/'));const sizes=await Promise.all(versions.map(async n=>{try{return(await stat(fsPath.join(dir,n))).size;}catch{return 0;} }));const totalBytes=sizes.reduce((a,b)=>a+b,0);let start=0;if(cursor){const idx=versions.indexOf(cursor);if(idx>=0)start=idx+1;}const slice=versions.slice(start,start+PAGE);const items:HistoryItem[]=await Promise.all(slice.map(async(name,i)=>{const meta=await readMeta(dir,name);return{id:name,pinned:await pinnedVersion(fsPath.join(dir,name)),capturedAt:meta.capturedAt,reason:meta.reason,sizeBytes:sizes[start+i]};}));return{items,totalCount:versions.length,totalBytes,limits:effectiveHistoryLimits((await readDB()).settings),nextCursor:start+PAGE<versions.length&&items.length?items[items.length-1].id:null};}
export async function revisionRaw(id:string,name:string){await requireVisibleDoc(id);if(!/^[\w-]+_[0-9a-f-]{36}\.md$/.test(name)||name.includes('..'))throw Error('Invalid revision');try{return await readFile(fsPath.join(historyRoot,...id.split('/'),name),'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')throw new HttpError('Revision not found',404);throw e;}}
export async function restore(id:string,name:string,baseHash?:string){return saveDoc(id,await revisionRaw(id,name),'restore',baseHash);}
export async function reorder(parent:string,kind:'docs'|'folders'|'mixed',items:string[]){
 return withLibraryLock(async()=>{
   if(parent)safeFolder(parent);
   if(!['docs','folders','mixed'].includes(kind)||!Array.isArray(items)||new Set(items).size!==items.length)throw Error('Invalid order');
   const documents=kind==='folders'?[]:(await listDocs()).filter(doc=>doc.category===parent);
   const folders=kind==='docs'?[]:(await listFolders()).filter(folder=>path.dirname(folder.path)===(parent||'.'));
   const siblings=[...documents.map(doc=>kind==='mixed'?'doc:'+doc.id:doc.id),...folders.map(folder=>kind==='mixed'?'folder:'+folder.path:folder.path)];
   const requested=new Set(items);
   if(siblings.length!==items.length||siblings.some(key=>!requested.has(key)))throw Error('Order must contain all siblings');
   return writeDB(db=>{db.navigationOrder[kind+':'+parent]=items;return items;});
 });
}
function normalize(target:string,docId:string,known:Set<string>){let name=target.split(/[?#]/)[0].replace(/\.md$/i,'').trim();if(name.startsWith('http')||!name)return null;let resolved=name.startsWith('/docs/')?name.slice(6):name.startsWith('/')?name.slice(1):path.normalize(path.join(path.dirname(docId),name));if(known.has(name))resolved=name;return known.has(resolved)?resolved:null;}
let linkCache:{version:number;edges:Map<string,Set<string>>}|null=null;
function brief(doc:DocInfo){const {content:_c,raw:_r,...summary}=doc;return summary;}
export async function links(id:string){const {docs,version}=await readLibrary(),ids=new Set(docs.map(d=>d.id));if(!ids.has(id))throw Error('Document not found');if(!linkCache||linkCache.version!==version){const edges=new Map<string,Set<string>>(),rx=/\[[^\]]*\]\(([^)]+)\)|\[\[([^\]]+)\]\]/g;for(const d of docs){const body=(d.content||'').replace(/```[\s\S]*?```/g,'');const targets=new Set<string>();for(const match of body.matchAll(rx)){const target=normalize(match[1]||match[2],d.id,ids);if(target&&target!==d.id)targets.add(target);}edges.set(d.id,targets);}if(!linkCache||linkCache.version<version)linkCache={version,edges};}const edges=linkCache.edges,incoming=docs.filter(d=>edges.get(d.id)?.has(id)),outgoing=docs.filter(d=>edges.get(id)?.has(d.id)),origin=docs.find(d=>d.id===id)!;const related=docs.filter(d=>d.id!==id&&d.category===origin.category&&!incoming.includes(d)&&!outgoing.includes(d)).slice(0,6);return {incoming:incoming.map(brief),outgoing:outgoing.map(brief),related:related.map(brief)};}
