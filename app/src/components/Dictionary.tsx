'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {findTerms} from '@/lib/term-search';
import Link from 'next/link';
import {AlertCircle,ArrowRight,BookA,FileText,MessageSquarePlus,Pencil,Plus,Search,Trash2,X} from 'lucide-react';
import {atlasJson} from '@/lib/atlas-client';
import type {DocInfo,Term} from '@/lib/types';
import {useApiError,useLocale} from './LocaleProvider';
import {Tooltip} from './Tooltip';
import {ConfirmDialog,Dialog} from './ui/dialog';
import {Button,Checkbox,Field,IconButton,Input,Textarea} from './ui/controls';
import {Select} from './ui/select';
import {LibraryFilters} from './LibraryFilters';

const SELECTION_ALLOWED='.reader-inner, .main-inner, .dictionary-page, .comments-body';
const SELECTION_BLOCKED='input, textarea, select, button, [contenteditable="true"], .monaco-editor, .find-bar, .format-bar, .editor-scroll, .term-selection, [data-ui-dialog]';

export function SelectionTools({scope,reader,lookup,comment}:{scope:RefObject<HTMLElement|null>;reader:RefObject<HTMLDivElement|null>;lookup:(q:string)=>void;comment?:()=>void}){
 const {t}=useLocale();
 const [hit,setHit]=useState<{q:string;x:number;y:number;canComment:boolean}|null>(null);
 useEffect(()=>{
  const elementOf=(node:Node|null)=>(node instanceof Element?node:node?.parentElement??null);
  const update=()=>{
   const s=window.getSelection(),q=s?.toString().trim();
   if(!s?.rangeCount||s.isCollapsed||!q||q.length>500){setHit(null);return;}
   const anchor=s.anchorNode,focus=s.focusNode;
   if(!scope.current?.contains(anchor)||!scope.current.contains(focus)){setHit(null);return;}
   const range=s.getRangeAt(0);
   const commonEl=elementOf(range.commonAncestorContainer),anchorEl=elementOf(anchor),focusEl=elementOf(focus);
   if(!commonEl||!anchorEl||!focusEl)return setHit(null);
   if(!anchorEl.closest(SELECTION_ALLOWED)||!focusEl.closest(SELECTION_ALLOWED)){setHit(null);return;}
   if(commonEl.closest(SELECTION_BLOCKED)||anchorEl.closest(SELECTION_BLOCKED)||focusEl.closest(SELECTION_BLOCKED)){setHit(null);return;}
   const box=range.getBoundingClientRect();
   if(!box.width&&!box.height){setHit(null);return;}
   const canComment=!!comment&&!!reader.current?.contains(anchor)&&!!reader.current.contains(focus);
   const width=canComment?88:48;
   const x=Math.max(8,Math.min(box.left,innerWidth-width-8));
   const y=box.top>=110?box.top-48:Math.min(innerHeight-52,box.bottom+8);
   setHit({q,x,y,canComment});
  };
  const hide=()=>setHit(null);
  document.addEventListener('selectionchange',update);
  window.addEventListener('scroll',hide,true);
  window.addEventListener('resize',hide);
  return ()=>{
   document.removeEventListener('selectionchange',update);
   window.removeEventListener('scroll',hide,true);
   window.removeEventListener('resize',hide);
  };
 },[scope,reader,comment]);
 if(!hit)return null;
 return (
  <div className="term-selection" role="toolbar" aria-label={t('terms.title')} style={{left:hit.x,top:hit.y}} onMouseDown={e=>e.preventDefault()}>
   <Tooltip content={t('terms.lookup')}>
    <IconButton label={t('terms.lookup')} onClick={()=>{lookup(hit.q);setHit(null);}}>
     <BookA size={16}/>
    </IconButton>
   </Tooltip>
   {hit.canComment&&comment&&(
    <Tooltip content={t('terms.comment')}>
     <IconButton label={t('terms.comment')} onClick={()=>{comment();setHit(null);}}>
      <MessageSquarePlus size={16}/>
     </IconButton>
    </Tooltip>
   )}
  </div>
 );
}

const EMPTY_TERM:Term={id:'',name:'',definition:'',docId:''};
const NO_DOC='__none__';

export default function Dictionary({initialQuery,docs,readOnly,search}:{initialQuery:string;docs:DocInfo[];readOnly:boolean;search:(q:string)=>void}){
 const {t,compareText,lowerText}=useLocale();
 const formatError=useApiError();
 const [terms,setTerms]=useState<Term[]>([]);
 const [q,setQ]=useState(initialQuery);
 const [draft,setDraft]=useState<Term|null>(null);
 const [remove,setRemove]=useState<Term|null>(null);
 const [error,setError]=useState('');
 const [modalError,setModalError]=useState('');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const searchRef=useRef<HTMLInputElement>(null);

 useEffect(()=>{setQ(initialQuery);},[initialQuery]);

 const refresh=useCallback(async()=>{
  setError('');
  setLoading(true);
  try{
   setTerms(await atlasJson<Term[]>('/api/terms'));
  }catch(e){
   setError(formatError(e));
  }finally{
   setLoading(false);
  }
 },[formatError]);

 useEffect(()=>{void refresh();},[refresh]);

 const docMap=useMemo(()=>new Map(docs.map(d=>[d.id,d])),[docs]);
 const needle=lowerText(q.trim().normalize());
 const [topic,setTopic]=useState(''),[unlinked,setUnlinked]=useState(false),[sort,setSort]=useState('name');
 const topics=useMemo(()=>Array.from(new Set(terms.flatMap(term=>term.topic?[term.topic]:[]))).sort(compareText),[terms,compareText]);
 const activeTopic=topics.includes(topic)?topic:'';
 const filterCount=Number(!!activeTopic)+Number(unlinked);
 const clearFilters=()=>{setTopic('');setUnlinked(false);};
 const filtered=!!needle||filterCount>0;
 const matches=useMemo(()=>{
   const eligible=terms.filter(term=>(!activeTopic||term.topic===activeTopic)&&(!unlinked||!docMap.has(term.docId)));
   const rows=findTerms(eligible,q,lowerText,compareText).map(hit=>hit.term);
   if(sort==='recent')rows.sort((a,b)=>(b.updatedAt??'').localeCompare(a.updatedAt??'')||compareText(a.name,b.name));
   return rows;
 },[terms,q,lowerText,compareText,activeTopic,unlinked,docMap,sort]);

 const openDraft=(term:Term)=>{
  setModalError('');
  setDraft({...term});
 };

 const closeDraft=()=>{
  if(busy)return;
  setModalError('');
  setDraft(null);
 };

 const save=async(term:Term,method:'POST'|'PATCH'|'DELETE')=>{
  setBusy(true);
  if(method==='DELETE')setError('');
  else setModalError('');
  try{
   const rows=await atlasJson<Term[]>('/api/terms'+(term.id?'/'+term.id:''),{
    method,
    headers:{'Content-Type':'application/json'},
    body:method==='DELETE'?undefined:JSON.stringify(term),
   });
   setTerms(rows);
   if(method!=='DELETE'&&needle&&!findTerms([term],q,lowerText,compareText).length)setQ('');
   setDraft(null);
   setRemove(null);
  }catch(e){
   const msg=formatError(e);
   if(method==='DELETE'){setError(msg);setRemove(null);}
   else setModalError(msg);
  }finally{
   setBusy(false);
  }
 };

 return (
  <div className="resource-library dictionary-page">
   <div className="resource-header">
    <div>
     <span className="resource-eyebrow">{t('terms.eyebrow')}</span>
     <h1>{t('terms.title')}</h1>
     <p>{t('terms.blurb')}</p>
    </div>
    {!readOnly&&(
     <div className="resource-header-actions">
      <Button variant="primary" disabled={loading} onClick={()=>openDraft({...EMPTY_TERM,name:q.trim()})}>
       <Plus size={17}/> {t('terms.add')}
      </Button>
     </div>
    )}
   </div>

   <div className="resource-summary">
    <span>{t('terms.summary.count',{count:terms.length})}</span>
    {needle&&!filterCount&&<span role="status">{t('terms.summary.matches',{count:matches.length})}</span>}
   </div>

   <div className="resource-toolbar">
    <label className="resource-search">
     <Search size={18}/>
     <Input ref={searchRef} aria-label={t('terms.lookup')} placeholder={t('terms.lookup')} value={q} onChange={e=>setQ(e.target.value)}/>
     {q&&(
      <IconButton label={t('common.close')} className="dictionary-clear" onClick={()=>{setQ('');searchRef.current?.focus();}}>
       <X size={15}/>
      </IconButton>
     )}
    </label>
    <LibraryFilters label={t('resources.filter.title')} count={filterCount} onClear={clearFilters}>
     <Field label={t('terms.topic')}>
      <Select label={t('terms.topic')} value={activeTopic?'topic:'+activeTopic:'all'} onValueChange={v=>setTopic(v==='all'?'':v.slice(6))}
       options={[{value:'all',label:t('terms.allTopics')},...topics.map(label=>({value:'topic:'+label,label}))]}/>
     </Field>
     <label className="dictionary-unlinked"><Checkbox checked={unlinked} onChange={e=>setUnlinked(e.target.checked)}/> {t('terms.unlinked')}</label>
    </LibraryFilters>
    <Select label={t('terms.sort')} value={sort} onValueChange={setSort} options={[{value:'name',label:'A–Z'},{value:'recent',label:t('terms.recent')}]}/>
    {q.trim()&&(
     <Button variant="secondary" onClick={()=>search(q.trim())}>
      <Search size={15}/> {t('terms.searchDocs')}
     </Button>
    )}
   </div>

   {filterCount>0&&(
    <div className="resource-active-filters" aria-label={t('resources.filter.title')}>
     {activeTopic&&<Button aria-label={t('common.remove')+' '+t('terms.topic')+' '+activeTopic} onClick={()=>setTopic('')}>{t('terms.topic')}: {activeTopic}<X size={14}/></Button>}
     {unlinked&&<Button aria-label={t('common.remove')+' '+t('terms.unlinked')} onClick={()=>setUnlinked(false)}>{t('terms.unlinked')}<X size={14}/></Button>}
     <Button className="resource-clear-filters" onClick={clearFilters}>{t('resources.filter.clear')}</Button>
     <span role="status">{t('terms.summary.matches',{count:matches.length})}</span>
    </div>
   )}

   {error?(
    <div className="resource-empty" role="alert">
     <AlertCircle size={32}/>
     <p>{error}</p>
     <Button variant="ghost" onClick={()=>void refresh()}>{t('common.retry')}</Button>
    </div>
   ):loading?(
    <div className="resource-empty" role="status">{t('common.loading')}</div>
   ):!matches.length?(
    <div className="resource-empty">
     <BookA size={42}/>
     <h3>{filtered?t('terms.missing'):t('terms.empty')}</h3>
     <p>{filtered?t('terms.missingHint'):t('terms.emptyHint')}</p>
     <div className="dictionary-empty-actions">
      {q.trim()&&(
       <Button variant="secondary" onClick={()=>search(q.trim())}>
        <Search size={15}/> {t('terms.searchDocs')}
       </Button>
      )}
      {!readOnly&&(
       <Button variant="primary" onClick={()=>openDraft({...EMPTY_TERM,name:q.trim()})}>
        <Plus size={16}/> {t('terms.add')}
       </Button>
      )}
     </div>
    </div>
   ):(
    <div className="dictionary-list">
     {matches.map(term=>{
      const linkedDoc=term.docId?docMap.get(term.docId):undefined;
      return (
       <article className="dictionary-card" key={term.id}>
        <div className="dictionary-card-head">
         <h2>{term.name}</h2>
         {!readOnly&&(
          <div className="dictionary-card-actions">
           <Tooltip content={t('common.edit')}>
            <IconButton label={t('common.edit')} onClick={()=>openDraft(term)}>
             <Pencil size={15}/>
            </IconButton>
           </Tooltip>
           <Tooltip content={t('common.delete')}>
            <IconButton label={t('common.delete')} className="resource-delete" onClick={()=>setRemove(term)}>
             <Trash2 size={15}/>
            </IconButton>
           </Tooltip>
          </div>
         )}
        </div>
        {(term.topic||term.aliases?.length)?<small>{[term.topic,...term.aliases??[]].filter(Boolean).join(' · ')}</small>:null}
        <p className="dictionary-definition">{term.definition}</p>
        {term.example&&<p className="term-example"><strong>{t('terms.example')}</strong> {term.example}</p>}
        {linkedDoc&&(
         <Link className="dictionary-doc-link" href={'/docs/'+linkedDoc.id}>
          <FileText size={14}/>
          <span>{linkedDoc.title}</span>
          <ArrowRight size={13}/>
         </Link>
        )}
       </article>
      );
     })}
    </div>
   )}

   {draft&&(
    <Dialog title={draft.id?t('terms.edit'):t('terms.add')} busy={busy} onOpenChange={v=>{if(!v)closeDraft();}}>
     <form className="modal dictionary-modal" data-ui-block-shortcuts="" onSubmit={e=>{e.preventDefault();void save(draft,draft.id?'PATCH':'POST');}}>
      <div className="modal-heading">
       <h2>{draft.id?t('terms.edit'):t('terms.add')}</h2>
       <IconButton label={t('common.close')} disabled={busy} onClick={closeDraft}>
        <X size={18}/>
       </IconButton>
      </div>
      {modalError&&<p className="dictionary-error" role="alert">{modalError}</p>}
      <Field label={t('terms.name')}>
       <Input autoFocus required maxLength={180} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/>
      </Field>
      <Field label={t('terms.definition')}>
       <Textarea required maxLength={10000} rows={5} value={draft.definition} onChange={e=>setDraft({...draft,definition:e.target.value})}/>
      </Field>
      <Field label={t('terms.aliasInput')}>
       <Input value={draft.aliases?.join(',')??''} onChange={e=>setDraft({...draft,aliases:e.target.value.split(',')})}/>
      </Field>
      <Field label={t('terms.topic')}>
       <Input maxLength={180} value={draft.topic??''} onChange={e=>setDraft({...draft,topic:e.target.value})}/>
      </Field>
      {topics.length>0&&(
       <div className="dictionary-topic-picks" role="group" aria-label={t('terms.topic')}>
        {topics.map(value=><Button key={value} size="sm" variant={draft.topic===value?'secondary':'ghost'} onClick={()=>setDraft({...draft,topic:value})}>{value}</Button>)}
       </div>
      )}
      <Field label={t('terms.example')}>
       <Textarea rows={2} maxLength={5000} value={draft.example??''} onChange={e=>setDraft({...draft,example:e.target.value})}/>
      </Field>
      <Field label={t('terms.document')}>
       <Select
        label={t('terms.document')}
        value={draft.docId||NO_DOC}
        onValueChange={v=>setDraft({...draft,docId:v===NO_DOC?'':v})}
        options={[{value:NO_DOC,label:'—'},...docs.map(d=>({value:d.id,label:d.title}))]}
       />
      </Field>
      <div className="modal-actions">
       <Button variant="ghost" disabled={busy} onClick={closeDraft}>{t('common.cancel')}</Button>
       <Button variant="primary" disabled={busy||!draft.name.trim()||!draft.definition.trim()} type="submit">{t('common.save')}</Button>
      </div>
     </form>
    </Dialog>
   )}

   {remove&&(
    <ConfirmDialog title={t('common.delete')} danger busy={busy} onCancel={()=>setRemove(null)} onConfirm={()=>void save(remove,'DELETE')}>
     <p>{remove.name}</p>
    </ConfirmDialog>
   )}
  </div>
 );
}
