'use client';
import ArtifactViewer from './artifacts/ArtifactViewer';
import {viewerFor} from '@/lib/viewer-registry';
import React,{useRef} from 'react';
import type {DocKind} from '@/lib/types';
import {looksLikeOpenApi} from '@/lib/spec';
import OpenApiView from './OpenApiView';
import SourceEditor,{type EditorRef} from './SourceEditor';
import ExpandablePreview from './ExpandablePreview';
import SqlView from './SqlView';

export default function DocBody({kind,source,dark,compact}:{kind:DocKind;source:string;dark:boolean;compact?:boolean}){
  const apiRef=useRef<EditorRef|null>(null);
  const openApi=kind!=='sql'&&looksLikeOpenApi(source);
  if(!openApi&&kind!=='sql'&&viewerFor('document.'+kind))return <ArtifactViewer name={'document.'+kind} source={source} dark={dark}/>;
  return <ExpandablePreview title={openApi?'OpenAPI':kind.toUpperCase()}>{expanded=>{
    if(kind==='sql')return <SqlView source={source} dark={dark} diagramOnly={compact&&!expanded}/>;
    if(openApi)return <OpenApiView source={source} dark={dark}/>;
    return <SourceEditor value={source} onChange={()=>{}} apiRef={apiRef} dark={dark} lang={kind==='json'?'json':'yaml'} height={expanded?'calc(90dvh - 105px)':undefined} readOnly/>;
  }}</ExpandablePreview>;
}
