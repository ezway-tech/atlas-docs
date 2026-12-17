'use client';
import React, {useMemo} from 'react';
import {useSourceAction} from './SourceNavigation';
import {endpointLocations} from '@/lib/source-targets';
import dynamic from 'next/dynamic';
import {parse} from 'yaml';
import 'swagger-ui-react/swagger-ui.css';
import {modelCollapsePlugin} from './ModelCollapse';
import {useLocale} from './LocaleProvider';

function endpointKey(op:Element){
 const path=op.querySelector('.opblock-summary-path');
 return op.querySelector('.opblock-summary-method')?.textContent?.trim()+' '+(path?.getAttribute('data-path')||path?.textContent?.trim());
}
function SwaggerLoading(){const {t}=useLocale();return <p>{t('docKind.openapi.loading')}</p>;}
const SwaggerUI = dynamic(() => import('swagger-ui-react'), {ssr: false, loading: () => <SwaggerLoading/>});
const plugins=[modelCollapsePlugin];

export default function OpenApiView({source,dark}:{source:string;dark?:boolean}){
 const {t}=useLocale();
 const jump=useSourceAction(source);
 const targets=useMemo(()=>endpointLocations(source),[source]);
 const root=React.useRef<HTMLDivElement>(null);
 React.useEffect(()=>{
  const box=root.current;
  if(!box)return;
  const index=()=>box.querySelectorAll<HTMLElement>('.opblock').forEach(op=>{
   const key=endpointKey(op),pos=targets.get(key);
   if(pos)op.dataset.sourceLine=String(jump.base+pos.line);else delete op.dataset.sourceLine;
  });
  const observer=new MutationObserver(index);
  observer.observe(box,{subtree:true,childList:true});
  index();
  return ()=>observer.disconnect();
 },[targets,jump.base]);
 const parsed=useMemo(():{spec:Record<string,unknown>}|{error:string}=>{
  try{
   const value=parse(source);
   if(!value||typeof value!=='object'||Array.isArray(value))return {error:t('docKind.openapi.notDoc')};
   return {spec:value as Record<string,unknown>};
  }catch(e){
   return {error:e instanceof Error?e.message:t('docKind.openapi.invalid')};
  }
 },[source,t]);
 if('error' in parsed)return <div className="spec-note"><p>{parsed.error}</p><pre className="spec-source">{source}</pre></div>;
 return <div ref={root} onClickCapture={e=>{
  const el=e.target as Element,op=el.closest('.opblock');
  if(!op)return;
  const name=endpointKey(op);
  const pos=targets.get(name);
  if(pos)jump.select(pos.line,name,!el.closest('button,a,input,textarea,select,[role=button],.opblock-summary'),pos.col);
 }} className={dark?'openapi-view dark':'openapi-view'}><div className="source-tools">{jump.action}</div><SwaggerUI spec={parsed.spec} docExpansion="list" defaultModelsExpandDepth={1} deepLinking={false} tryItOutEnabled plugins={plugins}/></div>;
}
