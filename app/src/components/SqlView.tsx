'use client';
import {useSourceAction} from './SourceNavigation';
import {sqlLocations} from '@/lib/source-targets';
import {Button as UiButton} from './ui/controls';

import {useViewState} from './ViewMemory';
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Background,Controls,ReactFlow,type Edge,type Node,type ReactFlowInstance} from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import '@xyflow/react/dist/style.css';
import {readSqlSchema,type SqlSchema} from '@/lib/sql-schema';
import SourceEditor,{type EditorRef} from './SourceEditor';
import {useLocale} from './LocaleProvider';
import type {PreviewZoomHandle} from './PreviewZoom';

function TableNode({data}:{data:{name:string;line?:number;columns:{name:string;type:string;pk:boolean;line?:number}[]}}){
 const {t}=useLocale();
 return <div className="sql-table" data-source-line={data.line} data-sql-name={data.name}><strong>{data.name}</strong><ul>{data.columns.map(column=><li key={column.name} data-source-line={column.line} data-sql-column={column.name}><span>{column.pk?'PK':''}</span><b>{column.name}</b><em>{column.type}</em></li>)}{!data.columns.length&&<li>{t('docKind.sql.referencedTable')}</li>}</ul></div>;
}
const nodeTypes={table:TableNode};

function layout(schema:SqlSchema,locations:ReturnType<typeof sqlLocations>,base:number){
 const line=(key:string)=>{const p=locations.get(key);return p?base+p.line:undefined};
 const graph=new dagre.graphlib.Graph();
 graph.setDefaultEdgeLabel(()=>({}));
 graph.setGraph({rankdir:'LR',nodesep:48,ranksep:80});
 const size=new Map<string,{width:number;height:number}>();
 for(const table of schema.tables){
  const width=240,height=42+Math.max(1,table.columns.length)*28;
  size.set(table.name,{width,height});
  graph.setNode(table.name,{width,height});
 }
 for(const edge of schema.edges)if(size.has(edge.from)&&size.has(edge.to))graph.setEdge(edge.from,edge.to);
 dagre.layout(graph);
 const nodes:Node[]=schema.tables.map(table=>{
  const box=size.get(table.name)!;
  const pos=graph.node(table.name);
  return {id:table.name,type:'table',position:{x:(pos?.x||0)-box.width/2,y:(pos?.y||0)-box.height/2},data:{name:table.name,line:line(table.name),columns:table.columns.map(c=>({...c,line:line(table.name+'\0'+c.name)}))},style:{padding:0,border:'none',background:'transparent',width:box.width},width:box.width,height:box.height};
 });
 const edges:Edge[]=schema.edges.filter(edge=>size.has(edge.from)&&size.has(edge.to)).map(edge=>({id:`${edge.from}.${edge.fromColumn}-${edge.to}.${edge.toColumn}`,source:edge.from,target:edge.to,label:edge.fromColumn+(edge.toColumn?` → ${edge.toColumn}`:''),animated:false}));
 return {nodes,edges};
}

export default function SqlView({source,dark,diagramOnly,compact,onZoomChange}:{source:string;dark:boolean;diagramOnly?:boolean;compact?:boolean;onZoomChange?:(zoom:PreviewZoomHandle|null)=>void}){
 const {t}=useLocale();
 const jump=useSourceAction(source);
 const targets=useMemo(()=>sqlLocations(source),[source]);
 const [schema,setSchema]=useState<SqlSchema|null>(null),[tab,setTab]=useViewState<'diagram'|'source'>('sqlTab','diagram');
 const apiRef=React.useRef<EditorRef|null>(null);
 const rfRef=useRef<ReactFlowInstance|null>(null);
 const [remembered,setRemembered]=useViewState<number|null>(compact?'sqlInline':'sqlFull',null);
 const [zoomScale,setZoomScale]=useState(1);
 const syncZoom=useCallback((next?:number)=>{
  const s=next??rfRef.current?.getZoom()??1;
  setZoomScale(s);
 },[]);
 const laid=useMemo(()=>schema&&schema.tables.length?layout(schema,targets,jump.base):null,[schema,targets,jump.base]);
 useEffect(()=>{
  if(!onZoomChange)return;
  if(!laid||(!diagramOnly&&tab!=='diagram')){onZoomChange(null);return;}
  onZoomChange({
   scale:zoomScale,
   min:0.2,
   max:2,
   onZoomOut:()=>{void rfRef.current?.zoomOut({duration:120});},
   onZoomIn:()=>{void rfRef.current?.zoomIn({duration:120});},
   onReset:()=>{void rfRef.current?.fitView({duration:120});},
  });
 },[onZoomChange,laid,tab,zoomScale]);
 useEffect(()=>{let cancel=false;const timer=setTimeout(()=>{void readSqlSchema(source).then(next=>{if(!cancel)setSchema(next);});},250);return()=>{cancel=true;clearTimeout(timer);};},[source]);
 if(!schema)return <div className="empty">{t('docKind.sql.loading')}</div>;
 if(!schema.tables.length)return <div className="spec-note"><p>{t('docKind.sql.noTables')}</p>{schema.error&&<p>{t(schema.error)}</p>}{!diagramOnly&&<SourceEditor value={source} onChange={()=>{}} apiRef={apiRef} dark={dark} lang="sql" readOnly/>}</div>;
 const canvas=laid?<><div className="source-tools">{jump.action}</div><div onClickCapture={e=>{
  const el=e.target as Element,name=el.closest<HTMLElement>('[data-sql-name]')?.dataset.sqlName;
  if(!name||e.defaultPrevented)return;
  const column=el.closest<HTMLElement>('[data-sql-column]')?.dataset.sqlColumn;
  const pos=targets.get(name+'\0'+column)||targets.get(name);
  if(pos)jump.select(pos.line,column?name+'.'+column:name,true,pos.col);
 }} className={compact?'sql-canvas md-sql-canvas':'sql-canvas'} onMouseDownCapture={e=>{if(e.button===1)e.preventDefault();}}><ReactFlow nodes={laid.nodes} edges={laid.edges} nodeTypes={nodeTypes} fitView minZoom={0.2} maxZoom={2} panOnDrag={[0,1]} colorMode={dark?'dark':'light'} proOptions={{hideAttribution:false}} onInit={inst=>{
  rfRef.current=inst;
  if(remembered)void inst.fitView({minZoom:remembered,maxZoom:remembered});
  syncZoom(inst.getZoom());
 }} onMoveEnd={(_,vp)=>setRemembered(vp.zoom)} onMove={(_,vp)=>syncZoom(vp.zoom)}><Background/><Controls/></ReactFlow></div></>:null;
 if(diagramOnly)return canvas;
 return <div className="sql-view"><div className="mode-tabs sql-tabs"><UiButton type="button" className={tab==='diagram'?'active':''} onClick={()=>setTab('diagram')}>{t('docKind.sql.tab.diagram')}</UiButton><UiButton type="button" className={tab==='source'?'active':''} onClick={()=>setTab('source')}>{t('docKind.sql.tab.source')}</UiButton></div>{tab==='diagram'?canvas:<SourceEditor value={source} onChange={()=>{}} apiRef={apiRef} dark={dark} lang="sql" readOnly/>}</div>;
}
