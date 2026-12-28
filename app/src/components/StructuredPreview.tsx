'use client';
import {useRef} from 'react';
import ExpandablePreview,{PreviewModes,type PreviewMode} from './ExpandablePreview';
import {PreviewZoomStage,usePreviewZoom} from './PreviewZoom';
import {useViewState} from './ViewMemory';
import {useSourceAction} from './SourceNavigation';
import SourceEditor,{type EditorRef} from './SourceEditor';
import DbmlPreview from './DbmlPreview';
import OpenApiView from './OpenApiView';

type Props={
  kind:'dbml'|'yaml'|'json';
  source:string;
  dark:boolean;
  embedded?:boolean;
  viewIndex?:number;
  diagramOnly?:boolean;
  canEditPreview?:boolean;
};

export default function StructuredPreview({kind,...props}:Props){
  return kind==='dbml'?<DbmlPreview {...props}/>:<ApiPreview {...props} kind={kind}/>;
}

function ApiPreview({kind,source,dark,embedded}:{
  kind:'yaml'|'json';
  source:string;
  dark:boolean;
  embedded?:boolean;
}){
  const jump=useSourceAction(source);
  const [mode,setMode]=useViewState<PreviewMode>('structuredMode','preview');
  const zoom=usePreviewZoom();
  const apiRef=useRef<EditorRef|null>(null);
  const api=<OpenApiView jump={jump} source={source} dark={dark}/>;
  return <ExpandablePreview title="OpenAPI" sourceAction={jump.action}
    center={<PreviewModes mode={mode} setMode={setMode}/>}
    zoom={mode!=='source'&&embedded?zoom.handle:undefined} inlineResizable={embedded} pauseInline>
    {()=> <div className={'artifact-content structured-content'+(mode==='split'?' is-split':'')+(embedded?' embedded':'')}>
      {mode!=='preview'&&<SourceEditor value={source} lang={kind} dark={dark} readOnly
        height="var(--pane-height)" apiRef={apiRef} onChange={()=>{}}/>}
      {mode!=='source'&&(embedded?<PreviewZoomStage mode="content" fluidContent scale={zoom.scale}
        panMode={zoom.panMode} onScaleChange={zoom.setScale}>{api}</PreviewZoomStage>:api)}
    </div>}
  </ExpandablePreview>;
}
