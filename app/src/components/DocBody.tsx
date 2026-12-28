'use client';
import ArtifactViewer from './artifacts/ArtifactViewer';
import {viewerFor} from '@/lib/viewer-registry';
import React,{useRef} from 'react';
import type {DocKind} from '@/lib/types';
import {looksLikeOpenApi} from '@/lib/spec';
import StructuredPreview from './StructuredPreview';
import SqlSourcePreview from './SqlSourcePreview';
import SourceEditor,{type EditorRef} from './SourceEditor';
import ExpandablePreview from './ExpandablePreview';

export default function DocBody({kind,source,docId,dark,compact,canEditDbmlPreview}:{kind:DocKind;source:string;docId?:string;dark:boolean;compact?:boolean;canEditDbmlPreview?:boolean}){

  const apiRef=useRef<EditorRef|null>(null);
  if(kind==='html'){
    const src=docId?.startsWith('project/')?'/api/docs/'+docId.split('/').map(encodeURIComponent).join('/')+'?bytes=1':undefined;
    return <ArtifactViewer name="document.html" source={source} src={src} dark={dark}/>;
  }
  if(kind==='sql')return <SqlSourcePreview source={source} dark={dark} docId={docId} compact={compact}/>;
  if(kind==='dbml'||looksLikeOpenApi(source))return <StructuredPreview key={kind}
    kind={kind==='dbml'||kind==='json'?kind:'yaml'} source={source} dark={dark} diagramOnly={compact&&kind==='dbml'} canEditPreview={canEditDbmlPreview}/>;
  if(viewerFor('document.'+kind))return <ArtifactViewer name={'document.'+kind} source={source} dark={dark}/>;
  return <ExpandablePreview title={kind.toUpperCase()}>{expanded=>{
    return <SourceEditor value={source} onChange={()=>{}} apiRef={apiRef} dark={dark} lang={kind==='json'?'json':'yaml'} height={expanded?'100cqh':undefined} readOnly/>;
  }}</ExpandablePreview>;
}
