'use client';
import ArtifactViewer from './artifacts/ArtifactViewer';
import {viewerFor} from '@/lib/viewer-registry';
import React,{useRef} from 'react';
import type {DocKind} from '@/lib/types';
import {looksLikeOpenApi} from '@/lib/spec';
import StructuredPreview from './StructuredPreview';
import SourceEditor,{type EditorRef} from './SourceEditor';
import ExpandablePreview from './ExpandablePreview';

export default function DocBody({kind,source,dark}:{kind:DocKind;source:string;dark:boolean;compact?:boolean}){

  const apiRef=useRef<EditorRef|null>(null);
  const openApi=kind!=='sql'&&looksLikeOpenApi(source);
  if(kind==='sql'||openApi)return <StructuredPreview key={kind} kind={kind==='sql'||kind==='json'?kind:'yaml'} source={source} dark={dark}/>;
  if(viewerFor('document.'+kind))return <ArtifactViewer name={'document.'+kind} source={source} dark={dark}/>;
  return <ExpandablePreview title={kind.toUpperCase()}>{expanded=>{
    return <SourceEditor value={source} onChange={()=>{}} apiRef={apiRef} dark={dark} lang={kind==='json'?'json':'yaml'} height={expanded?'100cqh':undefined} readOnly/>;
  }}</ExpandablePreview>;
}
