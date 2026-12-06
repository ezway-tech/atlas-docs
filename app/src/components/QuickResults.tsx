'use client';
import {useEffect,useMemo,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {atlasJson} from '@/lib/atlas-client';
import {findTerms} from '@/lib/term-search';
import type {Term,DocInfo} from '@/lib/types';
import {useApiError,useLocale} from './LocaleProvider';
import {Button} from './ui/controls';

export type SearchMode='all'|'docs'|'terms';

export default function QuickResults({query,mode,scoped,docs,hasOther,children,searchDocs,close}:{
 query:string;mode:SearchMode;scoped:boolean;docs:DocInfo[];hasOther:boolean;children:ReactNode;searchDocs:()=>void;close:()=>void;
}){
 const {t,lowerText,compareText}=useLocale();
 const formatError=useApiError();
 const [terms,setTerms]=useState<Term[]|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
 useEffect(()=>{
   if(scoped)return;
   let active=true;
   setTerms(null);setError('');
   atlasJson<Term[]>('/api/terms').then(rows=>{if(active)setTerms(rows);}).catch(e=>{if(active)setError(formatError(e));});
   return ()=>{active=false;};
 },[scoped,formatError,attempt]);
 const showTerms=!scoped&&mode!=='docs'&&(!!query||mode==='terms');
 const hits=useMemo(()=>showTerms?findTerms(terms??[],query,lowerText,compareText):[],[showTerms,terms,query,lowerText,compareText]);
 const docMap=useMemo(()=>new Map(docs.map(doc=>[doc.id,doc])),[docs]);
 const showOther=mode!=='terms';
 const waiting=showTerms&&!terms&&!error;
 const termRows=(entries:typeof hits)=>entries.map(({term,rank})=>{
   const linked=docMap.get(term.docId);
   return <details className="quick-term" key={term.id} open={!!query&&rank===0}>
    <summary><strong>{term.name}</strong> {term.topic&&<small>{term.topic}</small>}</summary>
    {!!term.aliases?.length&&<small>{term.aliases.join(' · ')}</small>}
    <p>{term.definition}</p>
    {term.example&&<p><strong>{t('terms.example')}</strong> {term.example}</p>}
    {linked&&<Link href={'/docs/'+linked.id} onClick={close}>{linked.title}</Link>}
   </details>;
 });
 const exact=query?hits.filter(hit=>hit.rank===0):[];
 const remaining=query?hits.filter(hit=>hit.rank!==0):hits;
 const group=(entries:typeof hits)=>entries.length>0&&<section aria-label={t('search.terms')}><div className="search-label">{t('search.terms')}</div>{termRows(entries)}</section>;
 return <div className="search-results">
   {group(exact)}
   {showOther&&children}
   {group(remaining)}
   {waiting&&<p role="status">{t('common.loading')}</p>}
   {showTerms&&error&&<p role="alert">{error} <Button onClick={()=>retry(n=>n+1)}>{t('common.retry')}</Button></p>}
   {!waiting&&!(showTerms&&error)&&!hits.length&&!(showOther&&hasOther)&&<div className="empty search-empty">
     <p>{t(mode==='terms'?'terms.missing':'search.dialog.empty')}</p>
     {mode==='terms'&&query&&<Button variant="ghost" onClick={searchDocs}>{t('terms.searchDocs')}</Button>}
   </div>}
 </div>;
}
