'use client';
import {useRef,useState} from 'react';
import ExpandablePreview,{PreviewModes,type PreviewMode} from './ExpandablePreview';
import {PreviewZoomStage,usePreviewZoom,type PreviewZoomHandle} from './PreviewZoom';
import {useViewState} from './ViewMemory';
import {useSourceAction} from './SourceNavigation';
import SourceEditor,{type EditorRef} from './SourceEditor';
import SqlView from './SqlView';
import OpenApiView from './OpenApiView';

type Props={kind:'sql'|'yaml'|'json';source:string;dark:boolean;embedded?:boolean};

export default function StructuredPreview({kind,source,dark,embedded}:Props){
  const sql=kind==='sql';
  const jump=useSourceAction(source);
  const [mode,setMode]=useViewState<PreviewMode>('structuredMode','preview');
  const [sqlZoom,setSqlZoom]=useState<PreviewZoomHandle|null>(null);
  const zoom=usePreviewZoom();
  const apiRef=useRef<EditorRef|null>(null);
  const api=<OpenApiView jump={jump} source={source} dark={dark}/>;
  const handle=sql?sqlZoom:embedded?zoom.handle:null;
  return <ExpandablePreview
    title={sql?'SQL':'OpenAPI'}
    sourceAction={jump.action}
    center={<PreviewModes mode={mode} setMode={setMode}/>}
    zoom={mode==='source'?undefined:handle??undefined}
    inlineResizable={embedded}
    pauseInline
  >
    {expanded=><div className={'artifact-content structured-content'+(mode==='split'?' is-split':'')+(embedded?' embedded':'')}>
      {mode!=='preview'&&<SourceEditor value={source} lang={kind} dark={dark} readOnly
        height="var(--pane-height)" apiRef={apiRef} onChange={()=>{}}/>}
      {mode!=='source'&&(sql?
        <SqlView jump={jump} source={source} dark={dark} compact={embedded&&!expanded}
          onZoomChange={embedded?setSqlZoom:undefined}/>:
        embedded?<PreviewZoomStage mode="content" fluidContent scale={zoom.scale}
          panMode={zoom.panMode} onScaleChange={zoom.setScale}>{api}</PreviewZoomStage>:api)}
    </div>}
  </ExpandablePreview>;
}
