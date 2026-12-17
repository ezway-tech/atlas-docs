'use client';
import React,{createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';
import {Bookmark,BookmarkCheck,AlertCircle} from 'lucide-react';
import {type Values,type Block,type Inventory,type SavedView,matchViews,readViews,reconcileViews,writeView} from '@/lib/preview-views';
import {DropdownMenu,MenuItem,MenuSeparator} from './ui/patterns';
import {IconButton} from './ui/controls';
import {Tooltip} from './Tooltip';
import {useLocale} from './LocaleProvider';

type DocumentViews={scope:string;doc:string;blocks:Inventory;matches:Map<number,SavedView>;defaults:Map<string,SavedView>;failed:boolean};
const DocumentContext=createContext<DocumentViews|null|undefined>(undefined);
type View={values:Values;update:(key:string,change:unknown,initial:unknown)=>void;menu:React.ReactNode};
const Context=createContext<View|null>(null);

export function ViewDocument({scope,doc,blocks,children}:{scope?:string;doc:string;blocks:Inventory;children:React.ReactNode}){
 const [loaded,setLoaded]=useState<DocumentViews>();
 useEffect(()=>{
  if(!scope)return;
  let active=true;
  readViews(scope).then(records=>{
   if(!active)return;
   const matches=matchViews(blocks,records.filter(r=>r.doc===doc));
   for(const [offset,record] of matches){
    const block=blocks.get(offset)!;
    if(block.signature===record.signature&&block.slot===record.slot)continue;
    const next={...record,...block,missing:undefined};
    matches.set(offset,next);
    void writeView(next.id,next).catch(()=>{});
   }
   const ids=new Set([...matches.values()].map(v=>v.id));
   void reconcileViews(scope,row=>row.doc===doc?ids.has(row.id):undefined).catch(()=>{});
   const defaults=new Map(records.filter(r=>!r.doc).map(r=>[r.kind,r]));
   setLoaded({scope,doc,blocks,matches,defaults,failed:false});
  }).catch(()=>{if(active)setLoaded({scope,doc,blocks,matches:new Map(),defaults:new Map(),failed:true});});
  return ()=>{active=false;};
 },[scope,doc,blocks]);
 return <DocumentContext.Provider value={!scope?undefined:loaded?.blocks===blocks&&loaded.scope===scope&&loaded.doc===doc?loaded:null}>{children}</DocumentContext.Provider>;
}
export function BlockView({offset,children}:{offset:number;children:React.ReactNode}){
 const document=useContext(DocumentContext);
 if(document===null)return null;
 const block=document?.blocks.get(offset);
 if(!document||!block)return <>{children}</>;
 return <Settings document={document} block={block} offset={offset}>{children}</Settings>;
}
export function useViewState<T,>(key:string,initial:T):[T,React.Dispatch<React.SetStateAction<T>>]{
 const context=useContext(Context);
 const [local,setLocal]=useState(initial);
 const update=context?.update;
 const set=useCallback((change:React.SetStateAction<T>)=>{
  if(update)update(key,change,initial);else setLocal(change);
 },[key,update,initial]);
 return [context?(context.values[key] as T??initial):local,set];
}
export function useViewMenu(){return useContext(Context)?.menu;}
export function useHasView(){return !!useContext(Context);}
function Settings({document,block,offset,children}:{document:DocumentViews;block:Block;offset:number;children:React.ReactNode}){
 const {t}=useLocale();
 const {scope,doc,defaults,matches}=document;
 const [saved,setSaved]=useState(()=>matches.get(offset));
 const [base,setBase]=useState(()=>defaults.get(block.kind));
 const [values,setValues]=useState<Values>(()=>saved?.values??base?.values??{});
 const [failed,setFailed]=useState(document.failed);
 const [revision,reset]=useState(0);
 const dirty=useRef(false);
 const update=useCallback((key:string,change:unknown,initial:unknown)=>{
  dirty.current=true;
  setValues(previous=>{
   const old=previous[key]??initial;
   const next=typeof change==='function'?change(old):change;
   return Object.is(old,next)?previous:{...previous,[key]:next};
  });
 },[]);
 const store=(id:string,row?:SavedView)=>{
  void writeView(id,row).then(()=>setFailed(false),()=>setFailed(true));
 };
 const save=(auto:boolean)=>{
  const id=saved?.id??JSON.stringify([scope,doc,block.slot,block.signature,Date.now()]);
  const row={...block,id,scope,doc,values,auto};
  dirty.current=false;matches.set(offset,row);setSaved(row);store(id,row);
 };
 useEffect(()=>{
  if(saved?.auto&&dirty.current)save(true);
  else if(!saved&&dirty.current&&Array.isArray(values.savedTables)&&values.savedTables.length)save(true);
 },[values]);
 const defaultId=JSON.stringify([scope,'',block.kind]);
 useEffect(()=>{
  const refresh=()=>setBase(defaults.get(block.kind));
  window.addEventListener('atlas-view-default',refresh);
  return ()=>window.removeEventListener('atlas-view-default',refresh);
 },[defaults,block.kind]);
 const changeDefault=(remove:boolean)=>{
  if(remove)defaults.delete(block.kind);
  else defaults.set(block.kind,{...block,id:defaultId,scope,doc:'',values,auto:false});
  store(defaultId,defaults.get(block.kind));
  window.dispatchEvent(new Event('atlas-view-default'));
 };
 const restore=()=>{
  if(saved)store(saved.id);
  matches.delete(offset);setSaved(undefined);dirty.current=false;
  setValues(base?.values??{});reset(n=>n+1);
 };
 const label=t(failed?'memory.error':saved?.auto?'memory.auto':saved?'memory.saved':'memory.title');
 const menu=<DropdownMenu align="end" trigger={<IconButton className="preview-icon-btn" label={label}>
  <Tooltip content={label}><span style={{display:'inline-flex',color:failed?'var(--danger,red)':saved?'var(--accent)':undefined}}>
   {failed?<AlertCircle size={17}/>:saved?<BookmarkCheck size={17}/>:<Bookmark size={17}/>}
  </span></Tooltip>
 </IconButton>}>
  <MenuItem onSelect={()=>save(!!saved?.auto)}>{t('memory.save')}</MenuItem>
  <MenuItem onSelect={()=>save(!saved?.auto)}>{t(saved?.auto?'memory.stop':'memory.auto')}</MenuItem>
  <MenuSeparator/>
  <MenuItem onSelect={()=>changeDefault(false)}>{t('memory.default')}</MenuItem>
  {base&&<MenuItem onSelect={()=>changeDefault(true)}>{t('memory.clear')}</MenuItem>}
  <MenuItem onSelect={restore}>{t('memory.reset')}</MenuItem>
 </DropdownMenu>;
 return <Context.Provider key={revision} value={{values,update,menu}}>{children}</Context.Provider>;
}
