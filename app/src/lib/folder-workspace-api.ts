import {detachNode} from './database-references';
import {jsonRename} from '@/lib/document-label';
import {viewerFor} from './viewer-registry';
import {projectIgnore} from '../library/project-ignore.mjs';
import path from 'node:path';
import {mkdir, readFile, realpath, unlink, rmdir, writeFile, stat} from 'node:fs/promises';
import type {NextRequest} from 'next/server';
import {loadCore} from './load-core';
import {defaults, docDraftContent, mapDoc, readDB, writeDB, slug, withLibraryLock} from './store';
import {htmlStarter} from './html-document';
import {effectiveHistoryLimits} from './history-policy';
import type {DocInfo, Folder} from './types';

function segment(name:string){
  return /^[a-zA-Z0-9_. -]+$/.test(name)?name:'~'+Buffer.from(name).toString('base64url');
}
function filePath(id:string){
  const [prefix,...parts]=id.split('/');
  if(prefix!=='project'||!parts.length)throw Error('Invalid project path.');
  return parts.map(part=>{
    const name=part.startsWith('~')?Buffer.from(part.slice(1),'base64url').toString():part;
    if(!name||name.startsWith('.')||/[\\/:\x00]/.test(name)||name.toLowerCase()==='node_modules'||segment(name)!==part)throw Error('Invalid project path.');
    return name;
  }).join('/');
}
export function visibleDocument(rules:Awaited<ReturnType<typeof projectIgnore>>,folderMode:boolean){
  return (id:string)=>{
    if(!folderMode)return !rules.document(id);
    try{return !rules.matches(filePath(id));}catch{return false;}
  };
}
const response=(data:unknown,status=200)=>Response.json(data,{status});

export async function folderWorkspaceRequest(root:string,readOnly:boolean,seg:string[],req:NextRequest){
  const [name,...tail]=seg, method=req.method, query=req.nextUrl.searchParams;
  if(readOnly&&method!=='GET')return response({error:'This folder is read only. Grant write access and reopen it to make changes.'},403);
  async function metadata(){
    if(!readOnly)return readDB();
    try{
      const target=path.join(root,'db.json');
      if(await realpath(target)!==target)return {};
      const data=JSON.parse(await readFile(target,'utf8'));
      return data?.schemaVersion===2&&data.layout==='atlas-folder-v1'?data:{};
    }catch{return {};}
  }
  if(name==='terms')return readOnly?response((await metadata()).terms??[]):null;
  const core=await loadCore();
  const rules=await projectIgnore(root);
  function checkPath(file:string, directory=false){
    if(rules.matches(file,directory))throw Error('Unavailable project path.');
  }
  async function document(id:string){
    const file=filePath(id);
    const format=viewerFor(file);
    const filename=path.basename(file);
    const isHtml=/\.html$/i.test(file);
    async function artifact(){
      const target=await artifactPath(file),info=await stat(target);
      return {id,title:filename,category:id.split('/').slice(0,-1).join('/'),kind:'md' as const,artifact:true,description:'',order:999,updatedAt:info.mtime.toISOString(),text:'',headings:[],raw:'',content:''};
    }
    if(format&&!isHtml&&!/\.(?:json|ya?ml)$/i.test(file))return artifact();
    try{
      const {raw,version}=await core.readFolderDocument(root,file,rules);
      const info=await stat(path.join(root,file));
      return {...mapDoc(id,raw,info.mtime.toISOString(),filename),version};
    }catch(error){
      if(isHtml)return artifact();
      throw error;
    }
  }
  async function namedDocument(id:string){const doc=await document(id);return {...doc,title:(await metadata()).docTitles?.[id]??doc.title};}
  async function artifactPath(file:string){
    checkPath(file);
    const target=path.join(root,file);
    if(file.split('/')[0].toLowerCase()==='db.json'||await realpath(target)!==target||!(await stat(target)).isFile())throw Error('Unavailable project file.');
    return target;
  }
  async function directory(id:string){
    if(id&&id!=='project')checkPath(filePath(id),true);
    const target=!id||id==='project'?root:path.join(root,filePath(id));
    if(await realpath(target)!==target||!(await stat(target)).isDirectory())throw Error('Choose a folder inside this project.');
    return target;
  }
  if(method==='POST'&&(name==='folders'||name==='docs')){
    const input=await req.json(), parent=input.parent||input.folder||'project';
    return withLibraryLock(async()=>{
      const dir=await directory(parent), basename=slug(String(input.title||''));
      if(name==='folders'){
        checkPath(filePath(parent+'/'+basename),true);
        await mkdir(path.join(dir,basename));
        const id=parent+'/'+basename;
        await writeDB(db=>{db.folders.push({path:id,title:String(input.title),imageId:null,icon:null});});
        return response({path:id});
      }
      const ext=['json','yaml','sql','dbml','html'].includes(input.kind)?input.kind:'md';
      const filename=basename+'.'+ext;
      checkPath(filePath(parent+'/'+filename));
      const starter=ext==='html'?htmlStarter(String(input.title??'')):ext==='md'?'# '+input.title+'\n':ext==='json'?'{}\n':'';
      const raw=docDraftContent(input.raw,starter);
      await writeFile(path.join(dir,filename),raw,{flag:'wx'});
      return response(await document(parent+'/'+filename));
    });
  }
  if(name==='folders'&&method==='PATCH'){
    const input=await req.json();
    await directory(input.path);
    return response(await writeDB(db=>{
      const folder={path:input.path,title:String(input.title),icon:input.icon||null,imageId:input.imageId||null};
      db.folders=db.folders.filter(item=>item.path!==input.path).concat(folder);
      return folder;
    }));
  }
  if(name==='folders'&&method==='DELETE'){
    const id=query.get('path');
    if(!id||id==='project')return response({error:'Choose a subfolder.'},400);
    await rmdir(await directory(id));
    return response({ok:true});
  }
  if(name==='folder-image'&&method==='GET'){
    const file=filePath(tail.join('/')), target=path.join(root,file);
    const types:Record<string,string>={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.avif':'image/avif'};
    const mime=types[path.extname(file).toLowerCase()];
    if(!mime||rules.matches(file)||await realpath(target)!==target)return response({error:'Unavailable image.'},404);
    const info=await stat(target);
    if(!info.isFile()||info.size>32*1024*1024)return response({error:'Unavailable image.'},413);
    return new Response(new Uint8Array(await readFile(target)),{headers:{'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'}});
  }
  if(name==='docs'&&tail.length){
    const id=tail.join('/');
    if(query.has('smart')&&(method==='GET'||method==='PUT')){
     const {sheetRequest}=await import('./smart-files.mjs');
     const input=method==='PUT'?await req.json():undefined;
     return withLibraryLock(async()=>sheetRequest(await artifactPath(filePath(id)),root,input,undefined));
    }
    if(method==='GET'&&query.has('bytes')){
      const file=filePath(id),format=viewerFor(file);
      const sidecar=/\.(?:bin|png|jpe?g|webp|js|css)$/i.test(file);
      if(!format&&!sidecar)return response({error:'Unsupported file.'},415);
      const target=await artifactPath(file);
      if((await stat(target)).size>50*1024*1024)return response({error:'File exceeds 50 MiB.'},413);
      return new Response(new Uint8Array(await readFile(target)),{headers:{'Content-Type':format?.mime||'application/octet-stream','Content-Disposition':'attachment','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
    }
    if(method==='PATCH')return jsonRename(id,(await req.json()).title,document);
    if(method==='GET')return response(await namedDocument(id));
    if(method==='DELETE'){
      if((await document(id)).artifact)return response({error:'Preview only.'},405);
      await unlink(path.join(root,filePath(id)));
      await writeDB(db=>{if(db.docTitles)delete db.docTitles[id];detachNode(db,'doc',id);});
      return response({ok:true});
    }
    if(method==='PUT'){
      const {raw,version}=await req.json();
      if(typeof raw!=='string'||typeof version!=='string')return response({error:'Reload the document before saving.'},400);
      return withLibraryLock(async()=>{
        const result=await core.saveFolderDocument(root,filePath(id),raw,version);
        return result.conflict?response({error:'The file changed on disk. Copy your draft before reloading.'},409):response(await namedDocument(id));
      });
    }
  }
  if(method==='GET'&&['docs','folders','dashboard'].includes(name)){
    const {files,directories=[]}=await core.listFolderFiles(root,rules);
    const folders=new Map<string,Folder>();
    const docs:DocInfo[]=[];
    let documentCount=0;
    folders.set('project',{path:'project',title:path.basename(root),depth:1,icon:null,imageId:null});
    for(const dir of directories as string[]){
      const parts=dir.split('/'), id='project/'+parts.map(segment).join('/');
      folders.set(id,{path:id,title:parts.at(-1)!,depth:parts.length+1,icon:null,imageId:null});
    }
    for(const file of files){
      const parts=(file.path as string).split('/');
      let parent='project';
      for(const [index,dir] of parts.slice(0,-1).entries()){
        parent+='/'+segment(dir);
        folders.set(parent,{path:parent,title:dir,depth:index+2,icon:null,imageId:null});
      }
      if(name==='folders'||(!file.supported&&!viewerFor(file.path)))continue;
      try{
        if(name==='dashboard'){documentCount++;continue;}
        const {raw,content,...summary}=await document(parent+'/'+segment(parts.at(-1)!));
        docs.push(summary);
      }catch{
        const id=parent+'/'+segment(parts.at(-1)!);
        docs.push({id,title:parts.at(-1)!,category:parent,kind:'md',description:'Cannot read this file. Check its permissions, size and UTF-8 encoding, then reopen it.',order:999,updatedAt:'',text:'',headings:[]});
      }
    }
    if(name==='docs'){const titles=(await metadata()).docTitles;return response(docs.map(doc=>({...doc,title:titles?.[doc.id]??doc.title})));}
    if(name==='folders'){
      const saved=(await metadata()).folders??[];
      return response([...folders.values()].map(folder=>({...folder,...saved.find((item:Folder)=>item.path===folder.path)})));
    }
    const db=readOnly?null:await readDB();
    const visible=visibleDocument(rules,true);
    return response({docs:documentCount,folders:folders.size,topics:1,assets:db?.assets.length||0,comments:db?.comments.filter(c=>visible(c.docId)).length||0});
  }
  if(name==='history'&&!query.has('scan')&&!query.has('preview')){
    if(method==='POST'){
      const {id,version,baseHash}=await req.json();
      return withLibraryLock(async()=>{
        const file=filePath(id), revision=await core.folderRevision(root,file,version);
        const saved=await core.saveFolderDocument(root,file,revision.raw,baseHash);
        return saved.conflict?response({error:'The file changed on disk.'},409):response(await namedDocument(id));
      });
    }
    const file=filePath(query.get('id')||'');
    if(query.has('revision'))return response(await core.folderRevision(root,file,query.get('revision')));
    const versions:string[]=await core.folderRevisions(root,file);
    if(!query.has('detail'))return response({versions});
    const items=await Promise.all(versions.map(async id=>({id,capturedAt:new Date(Number(id.slice(0,13))).toISOString(),reason:'edit',sizeBytes:Buffer.byteLength((await core.folderRevision(root,file,id)).raw)})));
    return response({items,totalCount:items.length,totalBytes:items.reduce((sum,item)=>sum+item.sizeBytes,0),nextCursor:null,limits:effectiveHistoryLimits(defaults)});
  }
  if(name==='order'&&method==='PUT'){
    const {kind,parent,items}=await req.json();
    if(!['docs','folders','mixed'].includes(kind)||typeof parent!=='string'||!Array.isArray(items)||new Set(items).size!==items.length||!items.every(item=>typeof item==='string'))return response({error:'Invalid order.'},400);
    if(kind==='mixed'){
      const listing=await core.listFolderFiles(root,rules);
      const nodeId=(relative:string)=>'project/'+relative.split('/').map(segment).join('/');
      const keys=['folder:project',...(listing.directories??[]).map((dir:string)=>'folder:'+nodeId(dir)),...listing.files.filter((file:{path:string;supported:boolean})=>file.supported||viewerFor(file.path)).map((file:{path:string})=>'doc:'+nodeId(file.path))];
      const expected=keys.filter(key=>key.slice(key.indexOf(':')+1).split('/').slice(0,-1).join('/')===parent);
      const requested=new Set(items);
      if(expected.length!==items.length||expected.some(key=>!requested.has(key)))return response({error:'Order must contain all siblings.'},409);
    }
    return response(await writeDB(db=>{db.navigationOrder[kind+':'+parent]=items;return items;}));
  }
  if(['settings','order','comments'].includes(name)){
    if(!readOnly)return null;
    const saved=await metadata();return response(name==='settings'?{...defaults,...saved.settings}:name==='order'?saved.navigationOrder??{}:[]);
  }
  if(name==='links'){
    const id=query.get('id')||'', source=filePath(id);
    const {files}=await core.listFolderFiles(root,rules);
    const incoming:DocInfo[]=[],outgoing:DocInfo[]=[],related:DocInfo[]=[];
    function targets(content:string,file:string){
      return [...content.matchAll(/\[[^\]]*\]\(([^ )#]+)(?:#[^)]*)?\)/g)].map(match=>path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1])));
    }
    const origin=await document(id), linked=targets(origin.content||'',source);
    for(const file of files){
      if(!file.supported||file.path===source)continue;
      try{
        const doc=await document('project/'+file.path.split('/').map(segment).join('/'));
        const {content,raw,...brief}=doc;
        if(targets(content||'',file.path).includes(source))incoming.push(brief);
        else if(linked.includes(file.path))outgoing.push(brief);
        else if(brief.category===origin.category&&related.length<6)related.push(brief);
      }catch{continue;}
    }
    return response({incoming,outgoing,related});
  }
  if(name==='media'){
    if(readOnly)return method==='GET'&&!tail.length?response([]):response({error:'Media unavailable.'},404);
    const uploads=path.join(root,'.atlas-folder-uploads');
    if(method==='POST')await mkdir(uploads,{recursive:true});
    if(method==='POST'||tail.length&&tail[0]!=='referenced'){
      if(await realpath(uploads)!==uploads)throw Error('Invalid uploads directory.');
    }
    return null;
  }
  return response({error:'This operation is unavailable for this folder.'},409);
}
