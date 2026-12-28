'use client';
import React,{memo,useId,useLayoutEffect,type CSSProperties} from 'react';
import {BaseEdge,Handle,Position,getBezierPath,getStraightPath,getSmoothStepPath,useUpdateNodeInternals,type Node,type Edge,type EdgeProps} from '@xyflow/react';
import {ChevronDown,ChevronRight,KeyRound,Palette} from 'lucide-react';
import dagre from '@dagrejs/dagre';
import {IconButton,Tooltip} from './ui';
import {useT} from './LocaleProvider';
import {relationEnds,type Point,type Multiplicity,type Column,type Table,type View,type Diagram} from '@/lib/erd';

export type Picked={name:string;column?:string};
export type Commands={
  multi:(name:string)=>void;
  move:(name:string,x:number,y:number)=>void;
  select:(target:Picked)=>void;
  group:(name:string)=>void;
  moveGroup:(name:string,x:number,y:number)=>void;
  chooseColor:(name:string,group:boolean)=>void;
};
const width=242, header=42,row=30;
const tableHeight=(table:Table)=>header+table.columns.length*row+(table.external?24:0)+2;
export function arrangeTables(tables:Table[],view:View,columns:boolean){
  const positions:Record<string,Point>={};
  const remaining=new Map(tables.map(table=>[table.name,table]));
  const sections=view.groups.map(group=>{
    const members=group.members.flatMap(name=>{
      const table=remaining.get(name);
      remaining.delete(name);
      return table?[table]:[];
    });
    return {name:group.name,members};
  });
  const loose=[...remaining.values()];
  const span=Math.max(1,Math.ceil(Math.sqrt(loose.length)));
  for(let i=0;i<loose.length;i+=span)sections.push({name:'',members:loose.slice(i,i+span)});
  let x=60,y=64;
  for(const {name,members} of sections){
    const free=members.filter(table=>!view.pinned.includes(tableId(table.name)));
    if(!free.length)continue;
    if(name)positions[groupId(name)]={x,y};
    let dx=x,dy=y;
    for(const table of free){
      positions[tableId(table.name)]={x:dx,y:dy};
      if(columns)dy+=tableHeight(table)+84;else dx+=width+130;
    }
    if(columns)x+=width+154;else y+=Math.max(...free.map(tableHeight))+124;
  }
  return positions;
}
export const tableId=(name:string)=>'table:'+name;
const groupId=(name:string)=>'group:'+name;
type Data={inline:boolean;chosen:boolean;table:Table;fields:Column[];selected?:string;active:Set<string>;fk:Set<string>;
  commands:Commands;pinned:boolean;group?:string;line?:number;keys:string;};
export type GraphNode=Node<Data,'table'|'frame'>;
export type WireStyle='rounded'|'square'|'curved'|'straight';
export type GraphEdge=Edge<{refs:number[];mode:WireStyle;ends?:ReturnType<typeof relationEnds>;loop:boolean;boxes:{x:number;y:number;width:number;height:number}[]},'wire'>;

function HeaderColorButton({name,group,choose}:{name:string;group:boolean;choose:Commands['chooseColor']}){
  const t=useT(),label=t(group?'erd.groupColor':'erd.tableColor',{name});
  return <Tooltip content={label}><IconButton className="erd-header-color nodrag" size="sm" label={label}
    aria-haspopup="dialog" onClick={()=>choose(name,group)}><Palette size={15}/></IconButton></Tooltip>;
}

// Choose the higher-contrast text color for an arbitrary user-picked background.
function headerInk(hex:string){
  const [r,g,b]=[1,3,5].map(start=>{
    const value=parseInt(hex.slice(start,start+2),16)/255;
    return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
  });
  return .2126*r+.7152*g+.0722*b>.179?'black':'white';
}

const TableNode=memo(function TableNode({id,data}:{id:string;data:Data}){
  const t=useT(),update=useUpdateNodeInternals();
  const {table,fields,commands,selected,active,group}=data;
  const name=table.name;
  useLayoutEffect(()=>{update(id)},[id,update,data.keys]);
  const ports=(key:string)=><>
    <Handle id={'in:'+key} type="target" position={Position.Left} isConnectable={false} />
    <Handle id={'outLeft:'+key} type="source" position={Position.Left} isConnectable={false} />
    <Handle id={'inRight:'+key} type="target" position={Position.Right} isConnectable={false} />
    <Handle id={'out:'+key} type="source" position={Position.Right} isConnectable={false} />
  </>;
  return <div className="sql-table" data-sql-name={name} data-source-line={data.line}>
    <div className="erd-head">
      {group?<GroupHeader data={data} closed/>:<>
        <button type="button" className="erd-grip" aria-pressed={data.chosen} onKeyDown={e=>{
          if(!e.key.startsWith('Arrow')||data.pinned||e.altKey||e.ctrlKey||e.metaKey)return;
          e.preventDefault();e.stopPropagation();
          commands.move(name,Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'));
        }} onClick={e=>{if(e.shiftKey)commands.multi(name);else commands.select({name})}}>{data.inline?<span className="erd-text nodrag" onMouseDown={e=>{if(e.button===0)e.stopPropagation()}}>{name}</span>:name}</button>
        <HeaderColorButton name={name} group={false} choose={commands.chooseColor}/>
      </>}
      {ports('')}
    </div>
    {fields.map(c=><div key={c.name} className={'erd-field nodrag'+(selected===c.name||active.has(c.name)?' erd-field-related':'')} data-sql-column={c.name} data-source-line={c.line}>
      {ports(c.name)}
      <button type="button" onClick={e=>{if(e.shiftKey)commands.multi(name);else commands.select({name,column:c.name})}}>
        <span>{c.pk?<KeyRound size={13} aria-label="PK"/>:data.fk.has(c.name)?'FK':c.unique?'UQ':''}</span>
        <b>{c.name}</b><em>{c.type}</em>
      </button>
    </div>)}
    {table.external&&<small>{t('docKind.sql.referencedTable')}</small>}
  </div>;
});
function GroupHeader({data,closed=false}:{data:Data;closed?:boolean}){
  const name=data.table.name,t=useT();
  const label=t(closed?'erd.expand':'erd.collapse')+' · '+name;
  const Chevron=closed?ChevronRight:ChevronDown;
  return <>
    <Tooltip content={label}><IconButton className="erd-group-toggle nodrag" size="sm" label={label}
      aria-expanded={!closed} onClick={()=>data.commands.group(name)}><Chevron size={15}/></IconButton></Tooltip>
    <span className="erd-frame-label" role="group" tabIndex={data.pinned?undefined:0}
      aria-label={data.pinned?name:t('erd.moveGroup',{name})} onKeyDown={e=>{
        if(data.pinned||!e.key.startsWith('Arrow')||e.altKey||e.ctrlKey||e.metaKey)return;
        e.preventDefault();e.stopPropagation();
        data.commands.moveGroup(name,Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'));
      }}>{name}</span>
    <HeaderColorButton name={name} group choose={data.commands.chooseColor}/>
  </>;
}
function GroupFrame({data}:{data:Data}){
  return <div className="erd-frame-header"><GroupHeader data={data}/></div>;
}
export const nodeTypes={table:TableNode,frame:GroupFrame};

function EndMark({id,value}:{id:string;value:Multiplicity}){
  const many=value.endsWith('*'),optional=value.startsWith('0');
  return <marker id={id} orient="auto-start-reverse" markerUnits="userSpaceOnUse"
    markerWidth="18" markerHeight="10" viewBox="-13 -5 18 10" refX="0" refY="0">
    <g stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" fill="none">
      {many&&<path className="erd-crow-foot" d="M-6 0 L3 -3.5 M-6 0 H3 M-6 0 L3 3.5"/>}
      {optional?<circle cx={many?-8.25:-8} cy="0" r="2.25" fill="var(--surface)"/>:<path d={many?'M-9 -3.5 V3.5':'M-5 -3.5 V3.5'}/>}
      {value==='0..1'&&<path d="M-3 -3.5 V3.5"/>}
    </g>
  </marker>;
}

// Use a clear lane above intervening tables when a direct route crosses a table.
function Wire(props:EdgeProps<GraphEdge>){
  const {sourceX:x,sourceY:y,targetX:tx,targetY:ty,data}=props;
  const marker=useId().replaceAll(':','');
  const ends=data?.ends;
  const mode=data?.mode||'rounded';
  const side=props.sourcePosition===Position.Right?1:-1;
  const end=props.targetPosition===Position.Right?1:-1;
  const sameSide=side===end;
  const outside=side>0?Math.max(x,tx)+34:Math.min(x,tx)-34;
  const left=Math.min(x,tx,sameSide?outside:x),right=Math.max(x,tx,sameSide?outside:x);
  const obstacles=data?.boxes.filter(b=>b.x<right&&b.x+b.width>left&&
    b.y<Math.max(y,ty)+8&&b.y+b.height>Math.min(y,ty)-8)||[];
  let [path,labelX,labelY]=getSmoothStepPath({...props,borderRadius:mode==='square'?0:8,offset:34});
  if(data?.loop&&Math.abs(y-ty)<1){
    path='M'+x+' '+y+' c68 -58 68 58 0 0';
    labelX=x+51;
  }else if(obstacles.length&&!sameSide){
    const lane=Math.min(y,ty,...obstacles.map(b=>b.y))-26;
    labelX=(x+tx)/2;
    labelY=lane;
    path='M'+x+' '+y+' h'+(22*side)+' V'+lane+' H'+(tx+22*end)+' V'+ty+' H'+tx;
  }else if(mode==='curved'&&sameSide){
    const bend=outside+side*Math.min(65,Math.abs(y-ty)*.22);
    path='M'+x+' '+y+' C'+bend+' '+y+' '+bend+' '+ty+' '+tx+' '+ty;
    labelX=(x+tx+6*bend)/8;
    labelY=(y+ty)/2;
  }else if(mode==='curved'){
    [path,labelX,labelY]=getBezierPath(props);
  }else if(mode==='straight'&&sameSide){
    // A direct segment between stacked ports would sit on the table border.
    labelX=outside;
    labelY=(y+ty)/2;
    path='M'+x+' '+y+' L'+labelX+' '+labelY+' L'+tx+' '+ty;
  }else if(mode==='straight'){
    [path,labelX,labelY]=getStraightPath(props);
  }
  return <>
    {ends&&<defs>
      <EndMark id={marker+'-start'} value={ends.to}/>
      <EndMark id={marker+'-end'} value={ends.from}/>
    </defs>}
    <BaseEdge id={props.id} style={props.style} markerStart={ends?'url(#'+marker+'-start)':undefined}
      markerEnd={ends?'url(#'+marker+'-end)':undefined} label={props.label} labelX={labelX} labelY={labelY} path={path} interactionWidth={18}/>
    <g className="erd-wire-hover" fill="none" pointerEvents="none" aria-hidden="true">
      <path className="erd-wire-flow" d={path}/>
      {ends&&<>
        <text x={x+side*13} y={y-7}>{ends.to}</text>
        <text x={tx+end*13} y={ty+(data?.loop&&Math.abs(y-ty)<24?15:-7)}>{ends.from}</text>
      </>}
    </g>
  </>;
}
export const edgeTypes={wire:Wire};
type GraphOptions={
  mode:WireStyle;diagram:Diagram;view:View;selected:string[];picked?:Picked;highlight:number[];
  commands:Commands;base:number;inline:boolean;
  minimums?:Record<string,boolean>;
  tableColors?:Record<string,string>;
  groupColors:ReadonlyMap<string,string>;
};
export function graphFor({mode,diagram,view,selected,picked,highlight,commands,base,inline,groupColors,tableColors,minimums}:GraphOptions){
  const {tables,refs}=diagram;
  const sizes=new Map<string,{width:number;height:number}>();
  const graph=new dagre.graphlib.Graph();
  graph.setGraph({rankdir:'LR',nodesep:70,ranksep:122,marginx:56,marginy:54});
  graph.setDefaultEdgeLabel(()=>({}));
  const fields=new Map<string,Column[]>(),unit=new Map<string,string>();
  const collapsed=view.groups.filter(g=>g.closed&&g.members.some(n=>tables.some(t=>t.name===n)));
  for(const table of tables){
    const group=collapsed.find(g=>g.members.includes(table.name));
    const id=group?groupId(group.name):tableId(table.name);
    unit.set(table.name,id);
    const fk=new Set(refs.filter(r=>r.from===table.name).flatMap(r=>r.fromColumns));
    const cols=table.columns;
    fields.set(id,group?[]:cols);
    const size={width,height:group?header+2:tableHeight(table)};
    sizes.set(id,size);
    graph.setNode(id,size);
  }
  for(const ref of refs){
    const a=unit.get(ref.from),b=unit.get(ref.to);
    if(a&&b&&a!==b)graph.setEdge(a,b);
  }
  dagre.layout(graph);
  const nodes:GraphNode[]=[],edges:GraphEdge[]=[];
  const lit=new Map<string,Set<string>>();
  for(const i of highlight){
    const ref=refs[i];
    if(!ref)continue;
    for(const [name,cols] of [[ref.from,ref.fromColumns],[ref.to,ref.toColumns]] as const){
      const id=unit.get(name);
      if(!id)continue;
      lit.set(id,new Set([...(lit.get(id)||[]),...cols]));
    }
  }
  for(const [id,size] of sizes){
    const box=graph.node(id),group=collapsed.find(g=>groupId(g.name)===id);
    const table=group?{name:group.name,columns:[]}:tables.find(t=>tableId(t.name)===id)!;
    const position=view.positions[id]||{x:box.x-size.width/2,y:box.y-size.height/2};
    const displayed=fields.get(id)!;
    const pinned=view.pinned.includes(id)||!!group?.members.some(name=>view.pinned.includes(tableId(name)));
    const chosen=selected.includes(table.name)&&!group;
    const related=lit.has(id)||chosen;
    const data:Data={inline,chosen,table,fields:displayed,group:group?.name,commands,pinned,
      line:table.line?base+table.line:undefined,
      selected:picked?.name===table.name?picked.column:undefined,active:lit.get(id)||new Set(),
      fk:new Set(refs.filter(r=>r.from===table.name).flatMap(r=>r.fromColumns)),keys:JSON.stringify(displayed.map(c=>c.name))};
    const color=tableColors?.[id];
    const style:CSSProperties&Record<`--erd-${string}`,string|undefined>=group?
      {'--erd-group-color':groupColors.get(group.name)}:
      color?{'--erd-header':color,'--erd-header-ink':headerInk(color)}:{};
    nodes.push({id,position,type:'table',width:size.width,height:size.height,data,selected:chosen,selectable:!group,draggable:!pinned,
      className:[chosen||related?'erd-lit':'',highlight.length&&!related&&!chosen?'erd-faded':'',group?'erd-cluster':''].join(' '),
      style,
      dragHandle:group?'.erd-head':'.erd-grip',ariaLabel:table.name});
  }
  const rects=nodes.map(n=>({id:n.id,...n.position,width:n.width!,height:n.height!}));
  const bounds=new Map(rects.map(rect=>[rect.id,rect]));
  for(const g of view.groups.filter(g=>!g.closed)){
    const members=nodes.filter(n=>g.members.includes(n.data.table.name)&&!n.data.group&&n.type==='table');
    if(!members.length)continue;
    const x=Math.min(...members.map(n=>n.position.x))-18,y=Math.min(...members.map(n=>n.position.y))-40;
    const w=Math.max(...members.map(n=>n.position.x+n.width!))-x+18,h=Math.max(...members.map(n=>n.position.y+n.height!))-y+18;
    const pinned=g.members.some(name=>view.pinned.includes(tableId(name)));
    nodes.unshift({id:groupId(g.name),type:'frame',position:{x,y},width:w,height:h,
      style:{width:w,height:h,'--erd-group-color':groupColors.get(g.name)} as CSSProperties,
      className:'erd-frame',selectable:false,draggable:!pinned,dragHandle:'.erd-frame-header',focusable:false,zIndex:-1,
      data:{...members[0].data,pinned,table:{name:g.name,columns:[]}}});
  }
  const byName=new Map(tables.map(table=>[table.name,table]));
  const bundles=new Map<string,GraphEdge>();
  refs.forEach((r,index)=>{
    // DBML references point from FK to parent. Draw the flow from parent to FK.
    const source=unit.get(r.to),target=unit.get(r.from);
    if(!source||!target)return;
    const ends=relationEnds(r,byName.get(r.from),minimums);
    const grouped=source.startsWith('group:')||target.startsWith('group:');
    if(grouped&&source===target)return;
    const key=JSON.stringify([source,target,!!r.logical]);
    if(grouped&&bundles.has(key)){
      const edge=bundles.get(key)!;
      edge.data!.refs.push(index);
      if(edge.data!.ends?.from!==ends.from||edge.data!.ends?.to!==ends.to)edge.data!.ends=undefined;
      edge.label=String(edge.data!.refs.length);
      if(highlight.includes(index)){
        edge.className='erd-wire-lit';
      }
      return;
    }
    // Use facing sides for adjacent tables and the same outer side for stacked tables.
    const a=bounds.get(source)!,b=bounds.get(target)!;
    const stacked=Math.abs(a.x-b.x)<width+16;
    const right=stacked?a.y>=b.y:a.x<b.x;
    const targetRight=stacked?right:!right;
    const port=(id:string,col:string)=>fields.get(id)?.some(c=>c.name===col)?col:'';
    r.fromColumns.forEach((col,i)=>{
      if(grouped&&i)return;
      const hot=highlight.includes(index);
      const edge:GraphEdge={
        id:'rel-'+index+'-'+i,source,target,type:'wire',
        sourceHandle:(right?'out:':'outLeft:')+port(source,r.toColumns[i]),targetHandle:(targetRight?'inRight:':'in:')+port(target,col),
        label:grouped?'1':undefined,selectable:false,ariaLabel:r.to+'.'+r.toColumns[i]+' → '+r.from+'.'+col+' ('+ends.to+' – '+ends.from+')',
        className:(hot?'erd-wire-lit':highlight.length?'erd-faded':'')+(r.logical?' erd-logical':''),
        data:{refs:[index],mode,ends,loop:source===target,boxes:rects.filter(b=>b.id!==source&&b.id!==target)},
        style:{strokeDasharray:r.logical?'6 4':undefined,stroke:'currentColor',strokeWidth:1.1},
      };
      if(grouped)bundles.set(key,edge);
      edges.push(edge);
    });
  });
  return {nodes,edges};
}
