import type {Root,RootContent} from 'hast';
import {viewerFor} from './viewer-registry';
import {looksLikeOpenApi} from './spec';

export type Values=Record<string,unknown>;
export type Block={kind:string;signature:string;slot:string;headers?:string[]};
export type SavedView=Block&{id:string;scope:string;doc:string;values:Values;auto:boolean;missing?:number};
export type Inventory=Map<number,Block>;
const grace=30*86400000;
let connection:Promise<IDBDatabase>|undefined;
function database(){
 return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('atlas-preview-views',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('views',{keyPath:'id'}).createIndex('scope','scope');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}
export async function readViews(scope:string){
 const db=await database();
 return new Promise<SavedView[]>((resolve,reject)=>{
  const request=db.transaction('views').objectStore('views').index('scope').getAll(scope);
  request.onsuccess=()=>resolve(request.result.filter(v=>!v.missing||Date.now()-v.missing<grace));
  request.onerror=()=>reject(request.error);
 });
}
export async function writeView(id:string,record?:SavedView){
 const db=await database();
 return new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('views','readwrite'),store=tx.objectStore('views');
  if(record)store.put(record);else store.delete(id);
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(tx.error);
 });
}
// Only an authoritative document list or a complete reader render can mark a view missing.
export async function reconcileViews(scope:string,exists:(row:SavedView)=>boolean|undefined){
 const db=await database();
 const tx=db.transaction('views','readwrite');
 const cursor=tx.objectStore('views').index('scope').openCursor(scope);
 cursor.onsuccess=()=>{
  const c=cursor.result;if(!c)return;
  const row:SavedView=c.value;
  if(row.doc){
   const present=exists(row);
   if(row.missing&&Date.now()-row.missing>=grace)c.delete();
   else if(present===false&&!row.missing)c.update({...row,missing:Date.now()});
   else if(present&&row.missing)c.update({...row,missing:undefined});
  }
  c.continue();
 };
}
function digest(text:string){
 let a=2166136261,b=5381;
 for(let i=0;i<text.length;i++){
  a=Math.imul(a^text.charCodeAt(i),16777619);
  b=Math.imul(b,33)^text.charCodeAt(i);
 }
 return (a>>>0).toString(36)+'-'+(b>>>0).toString(36);
}
function text(node:RootContent):string{
 return node.type==='text'?node.value:node.type==='element'?node.children.map(text).join(''):'';
}
export function indexPreviews(blocks:Inventory){
 return ()=> (root:Root)=>{
  blocks.clear();
  const counts=new Map<string,number>();
  let heading='';
  function visit(node:RootContent){
   if(node.type!=='element')return;
   const offset=node.position?.start.offset;
   let kind='',identity='';
   let headers:string[]|undefined;
   if(/^h[1-6]$/.test(node.tagName))heading=String(node.properties.id??text(node));
   if(node.tagName==='table'){
    kind='table';
    const head=node.children.find(n=>n.type==='element'&&n.tagName==='thead');
    const row=head?.type==='element'?head.children.find(n=>n.type==='element'):null;
    const labels=row?.type==='element'?row.children.filter(n=>n.type==='element').map(n=>text(n).trim()):[];
    headers=labels.map(digest);
    identity=JSON.stringify(labels.sort());
   }else if(node.tagName==='img'){
    kind='image';identity=String(node.properties.src);
   }else if(node.tagName==='pre'){
    const code=node.children[0];
    const lang=code?.type==='element'?String(code.properties.className||'').replace(/^language-/,'').toLowerCase():'';
    identity=text(node).trimEnd();
    kind=['mermaid','sql','dbml','d2','vega','vega-lite','html','svg','dot','bpmn','geojson','csv','tsv','excalidraw'].includes(lang)?lang:'code';
    if((lang==='yaml'||lang==='yml')&&looksLikeOpenApi(identity))kind='openapi';
    if(lang==='artifact')try{
     const spec=JSON.parse(identity);
     if(typeof spec.name==='string'&&typeof spec.src==='string'&&viewerFor(spec.name)){
      kind=spec.name.split('.').pop().toLowerCase();identity=spec.src;
     }
    }catch{}
   }
   if(kind&&offset!==undefined){
    const base=kind+':'+digest(heading),index=counts.get(base)??0;
    counts.set(base,index+1);
    blocks.set(offset,{kind,headers,signature:digest(identity),slot:base+':'+index});
   }
   node.children.forEach(visit);
  }
  root.children.forEach(visit);
 };
}
export function matchViews(blocks:Inventory,saved:SavedView[]){
 const result=new Map<number,SavedView>(),available=new Set(saved);
 // Reserve exact matches before considering moved blocks or edited tables.
 for(const rule of ['both','signature','slot']){
  for(const [offset,block] of blocks){
   if(result.has(offset))continue;
   const candidates=[...available].filter(r=>r.kind===block.kind&&
    (rule==='slot'||r.signature===block.signature)&&(rule==='signature'||r.slot===block.slot));
   if(candidates.length!==1)continue;
   if(rule==='signature'&&[...blocks.values()].filter(b=>b.kind===block.kind&&b.signature===block.signature).length!==1)continue;
   if(rule==='slot'&&(block.kind!=='table'||!block.headers?.some(h=>candidates[0].headers?.includes(h))))continue;
   result.set(offset,candidates[0]);available.delete(candidates[0]);
  }
 }
 return result;
}
