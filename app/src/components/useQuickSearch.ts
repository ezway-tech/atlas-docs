import {useEffect,useRef,useState} from 'react';
import {createIndex,type LibraryData,type SearchData,type SearchHits,type SearchIndex,type SearchRequest,type WorkerReply,type WorkerRequest} from '@/lib/quick-search';

type Job=SearchRequest & LibraryData & SearchData;

export function useQuickSearch(job:Job){
 const {locale,docs,folders,comments,terms}=job;
 const [result,setResult]=useState<{job:Job;hits:SearchHits}>();
 const [fallback,setFallback]=useState(false);
 const worker=useRef<Worker|null>(null);
 const local=useRef<SearchIndex|null>(null);

 useEffect(()=>{
  const library={locale,docs,folders};
  if(fallback){
   local.current=createIndex(library);
   return ()=>{local.current=null;};
  }
  try{
   const thread=new Worker(new URL('../lib/quick-search.worker.ts',import.meta.url));
   worker.current=thread;
   thread.onerror=thread.onmessageerror=()=>setFallback(true);
   thread.postMessage({library} satisfies WorkerRequest);
  }catch{setFallback(true);}
  return ()=>{
   worker.current?.terminate();
   worker.current=null;
  };
 },[locale,docs,folders,fallback]);

 useEffect(()=>{
  const extra={comments,terms};
  if(local.current)local.current.update(extra);
  else worker.current?.postMessage({extra} satisfies WorkerRequest);
 },[locale,docs,folders,comments,terms,fallback]);

 const sequence=useRef(0);
 useEffect(()=>{
  const thread=worker.current;
  const id=++sequence.current;
  const {query,scope,mode}=job;
  const request={query,scope,mode};
  if(!thread){
   const timer=setTimeout(()=>{
    if(local.current)setResult({job,hits:local.current.search(request)});
   },0);
   return ()=>clearTimeout(timer);
  }
  thread.onmessage=({data}:MessageEvent<WorkerReply>)=>{
   if(data.id===id)setResult({job,hits:data.hits});
  };
  thread.postMessage({id,request} satisfies WorkerRequest);
  return ()=>{thread.onmessage=null;};
 },[job,fallback]);
 // Keep the previous list mounted but inert until the new reply, avoiding a blank frame per key.
 const prior=result?.job;
 const compatible=prior&&prior.docs===docs&&prior.folders===folders&&prior.locale===locale
  &&prior.mode===job.mode&&prior.scope===job.scope;
 return {result:compatible?result:undefined,pending:prior!==job};
}
