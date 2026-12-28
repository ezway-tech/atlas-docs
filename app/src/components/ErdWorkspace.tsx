'use client';
import {createContext} from 'react';
import type {DocInfo} from '@/lib/types';
import {atlasJson} from '@/lib/atlas-client';
import type {Diagram,Dialect} from '@/lib/erd';

export const ErdWorkspace=createContext<{
  docs:DocInfo[];
  current?:DocInfo;
  readOnly:boolean;
  create?:(title:string,raw:string)=>Promise<void>;
}|null>(null);

export const diagramRequest=(source:string,dialect:Dialect|'auto'|'dbml',output?:Dialect,migrations=false,signal?:AbortSignal)=>
  atlasJson<Diagram&{sql?:string}>('/api/erd',{method:'POST',headers:{'X-Atlas-ERD':'1'},
    body:JSON.stringify({source,dialect,output,migrations}),signal});

export function downloadText(filename:string,content:string){
  const url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
