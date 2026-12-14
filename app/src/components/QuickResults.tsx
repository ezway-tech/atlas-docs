'use client';
import {memo,useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import {ArrowRight,FileText,MessageSquare,Search,X} from 'lucide-react';
import {atlasJson} from '@/lib/atlas-client';
import type {SearchMode,SearchRequest} from '@/lib/quick-search';
import type {Term,DocInfo,Folder,Comment} from '@/lib/types';
import {useApiError,useLocale} from './LocaleProvider';
import {Button,Input} from './ui/controls';
import {Dialog} from './ui/dialog';
import {Collapsible,ToggleGroup} from './ui/patterns';
import {FolderMark} from './FolderMark';
import {Ellipsis} from './Tooltip';
import {useQuickSearch} from './useQuickSearch';

const noTerms:Term[]=[];

export default function QuickResults({initial,docs,folders,close}:{
 initial:SearchRequest;docs:DocInfo[];folders:Folder[];close:()=>void;
}){
 const {t,locale}=useLocale();
 const formatError=useApiError();
 const [text,setText]=useState(initial.query);
 const [mode,setMode]=useState(initial.mode);
 const [scope,setScope]=useState(initial.scope);
 const [comments,setComments]=useState<Comment[]>([]);
 const [terms,setTerms]=useState<Term[]|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
 useEffect(()=>{
  let active=true;
  atlasJson<Comment[]>('/api/comments').then(rows=>{if(active)setComments(rows);}).catch(()=>{});
  return ()=>{active=false;};
 },[]);
 useEffect(()=>{
  if(scope)return;
  let active=true;
  setTerms(null);setError('');
  atlasJson<Term[]>('/api/terms').then(rows=>{if(active)setTerms(rows);}).catch(e=>{if(active)setError(formatError(e));});
  return ()=>{active=false;};
 },[scope,formatError,attempt]);

 const query=text.trim();
 const job=useMemo(()=>({locale,docs,folders,comments,terms:terms??noTerms,query,mode,scope}),
  [locale,docs,folders,comments,terms,query,mode,scope]);
 const {result,pending}=useQuickSearch(job);
 return <Dialog title={t('search.dialog.title')} closeOnOutside onOpenChange={open=>{if(!open)close();}}>
  <div className="search-dialog">
   <div className="search-input">
    <Search size={19}/>
    <Input autoFocus aria-label={t('search.dialog.title')} value={text} onChange={e=>setText(e.target.value)}
     placeholder={t(scope?'search.dialog.placeholder':mode==='terms'?'terms.lookup':mode==='docs'?'terms.searchDocs':'search.allHint')}/>
    <Button aria-label={t('common.close')} onClick={close}><X size={18}/></Button>
   </div>
   {scope?<div className="search-scope">{t('search.dialog.scopeIn')} {folders.find(f=>f.path===scope)?.title||scope}
    <Button onClick={()=>setScope(null)}>{t('search.dialog.scopeClear')}</Button>
   </div>:<ToggleGroup className="search-modes" value={mode} onValueChange={v=>setMode(v as SearchMode)} label={t('search.dialog.title')}
    items={[{value:'all',label:t('search.all')},{value:'docs',label:t('search.dialog.section.docs')},{value:'terms',label:t('search.terms')}]}/>}
   <div className="search-results" aria-busy={pending} inert={pending}>
    {result&&<Rows data={result} close={close} setMode={setMode} retry={retry} waiting={!terms&&!error} error={error}/>}
   </div>
  </div>
 </Dialog>;
}

const Rows=memo(function Rows({data,close,setMode,retry,waiting,error}:{
 data:NonNullable<ReturnType<typeof useQuickSearch>['result']>;close:()=>void;
 setMode:(mode:SearchMode)=>void;retry:React.Dispatch<React.SetStateAction<number>>;waiting:boolean;error:string;
}){
 const {t}=useLocale();
 const {job,hits:result}=data;
 const {docs,folders,comments,query,mode,scope}=job;
 const docMap=useMemo(()=>new Map(docs.map(doc=>[doc.id,doc])),[docs]);
 const showTerms=!scope&&mode!=='docs'&&(!!query||mode==='terms');
 const loading=showTerms&&waiting;
 const hits=result.terms.map(({index,rank})=>({term:job.terms[index],rank}));
 const hasOther=(result.folders.length||result.docs.length||result.comments.length);
 const termRows=(entries:typeof hits)=>entries.map(({term})=>{
   const linked=docMap.get(term.docId);
   return <Collapsible className="quick-term" key={JSON.stringify([query,term.id])} summary={<><strong>{term.name}</strong>{term.topic&&<small>{t('terms.topic')} · {term.topic}</small>}</>}>
    <dl className="quick-term-body">
     <div><dt>{t('terms.definition')}</dt><dd>{term.definition}</dd></div>
     {!!term.aliases?.length&&<div><dt>{t('terms.aliases')}</dt><dd>{term.aliases.join(' · ')}</dd></div>}
     {term.example&&<div><dt>{t('terms.example')}</dt><dd>{term.example}</dd></div>}
     {linked&&<div><dt>{t('terms.document')}</dt><dd><Link href={'/docs/'+linked.id} onClick={close}>{linked.title}</Link></dd></div>}
    </dl>
   </Collapsible>;
 });
 const exact=query?hits.filter(hit=>hit.rank===0):[];
 const remaining=query?hits.filter(hit=>hit.rank!==0):hits;
 const group=(entries:typeof hits)=>entries.length>0&&<section aria-label={t('search.terms')}><div className="search-label">{t('search.terms')}</div>{termRows(entries)}</section>;
 return <>
    {group(exact)}
    {!!result.folders.length&&<div className="search-label">{t('search.dialog.section.folders')}</div>}
    {result.folders.map(index=>{
     const f=folders[index];
     return <Link href={'/folders/'+f.path} key={f.path} onClick={close}>
      <FolderMark imageId={f.imageId} icon={f.icon} size={17}/><span><strong>{f.title}</strong><Ellipsis as="small" text={f.path}/></span><ArrowRight size={16}/>
     </Link>;
    })}
    {!!result.docs.length&&<div className="search-label">{t('search.dialog.section.docs')}</div>}
    {result.docs.map(({index,jump,detail})=>{
     const d=docs[index];
     return <Link href={'/docs/'+d.id+(jump?'?q='+encodeURIComponent(query):'')} key={d.id} onClick={close}>
      <FileText size={17}/><span><strong>{d.title}</strong><Ellipsis as="small" text={detail}/></span><ArrowRight size={16}/>
     </Link>;
    })}
    {!!result.comments.length&&<div className="search-label">{t('search.dialog.section.comments')}</div>}
    {result.comments.map(({index,detail})=>{
     const c=comments[index];
     return <Link href={'/docs/'+c.docId+'?comment='+encodeURIComponent(c.id)} key={c.id} onClick={close}>
      <MessageSquare size={17}/><span><strong>{docMap.get(c.docId)?.title||c.docId}</strong><Ellipsis as="small" text={detail}/></span><ArrowRight size={16}/>
     </Link>;
    })}
    {group(remaining)}
    {loading&&<p role="status">{t('common.loading')}</p>}
    {showTerms&&error&&<p role="alert">{error} <Button variant="ghost" onClick={()=>retry(n=>n+1)}>{t('common.retry')}</Button></p>}
    {!loading&&!(showTerms&&error)&&!hits.length&&!hasOther&&<div className="empty search-empty">
     <p>{t(mode==='terms'?'terms.missing':'search.dialog.empty')}</p>
     {mode==='terms'&&query&&<Button variant="ghost" onClick={()=>setMode('docs')}>{t('terms.searchDocs')}</Button>}
    </div>}
 </>;
});
