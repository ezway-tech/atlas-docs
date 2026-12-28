'use client';
import {type CSSProperties,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Background,MiniMap,type MiniMapNodeProps,PanOnScrollMode,ReactFlow,SelectionMode,applyNodeChanges,type ReactFlowInstance} from '@xyflow/react';
import {Check,ChevronLeft,ChevronRight,Columns3,CornerDownRight,FileCode2,LayoutGrid,Map as MapIcon,MoveDiagonal,RotateCcw,Rows3,Route,Spline} from 'lucide-react';

import type {Diagram,Point,View} from '@/lib/erd';
import {useT} from './LocaleProvider';
import type {useSourceAction} from './SourceNavigation';
import {useViewState} from './ViewMemory';
import type {PreviewZoomHandle} from './PreviewZoom';
import {Button,ColorPicker,ContextMenu,DropdownMenu,IconButton,MenuItem,MenuSeparator,Toast,Tooltip} from './ui';
import {ErdDialog} from './ErdEditors';
import ErdTableList from './ErdTableList';
import {arrangeTables,type WireStyle,graphFor,nodeTypes,edgeTypes,tableId,type Commands,type Picked,type GraphNode,type GraphEdge} from './ErdGraph';

export type ErdTarget=Picked|{refs:number[]};
type Menu={x:number;y:number;line:number;label:string;edge?:GraphEdge};

export function sourceTarget(diagram:Diagram,line:number,endLine=line,text=''):ErdTarget|undefined{
  const identifier=text.trim().replace(/^["\x60]|["\x60]$/g,'');
  const named=identifier&&diagram.tables.find(table=>table.name===identifier);
  if(named)return {name:named.name};
  const refs=diagram.refs.flatMap((ref,index)=>ref.line&&ref.line<=endLine&&line<=(ref.endLine||ref.line)?[index]:[]);
  if(refs.length)return {refs};
  const table=diagram.tables.find(table=>table.line&&table.line<=endLine&&line<=(table.endLine||table.line));
  if(!table)return;
  const col=table.columns.find(column=>column.name===identifier||column.line===line);
  return {name:table.name,column:col?.name};
}

const wireIcons={rounded:Route,square:CornerDownRight,curved:Spline,straight:MoveDiagonal};
type Preferences={positions:Record<string,Point>;mode:WireStyle;map:boolean;minimums?:Record<string,boolean>;closed?:string[];tableColors?:Record<string,string>};
function readPreferences(key?:string):Preferences{
  const initial:Preferences={positions:{},mode:'rounded',map:true};
  if(!key)return initial;
  try{
    const value=JSON.parse(localStorage.getItem(key)||'null') as Preferences|null;
    if(value?.tableColors&&!Object.values(value.tableColors).every(color=>typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)))delete value.tableColors;
    if(value&&Object.hasOwn(wireIcons,value.mode)&&typeof value.map==='boolean'&&
      (!value.closed||Array.isArray(value.closed))&&value.positions&&
      Object.values(value.positions).every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))return value;
  }catch{/* Fall back to the document layout. */}
  return initial;
}
function MapTable({x,y,width,height,selected,id,color}:MiniMapNodeProps){
  if(id.startsWith('group:')&&height>50)return null;
  return <g transform={'translate('+x+' '+y+')'}>
    <rect width={width} height={height} rx={10} fill={selected?'var(--accentsoft)':'var(--surface)'} stroke="var(--muted)" strokeWidth={4}/>
    <rect width={width} height={Math.min(height,36)} rx={8} fill={color}/>
  </g>;
}

export type DiagramTools={
  mode:WireStyle;
  map:boolean;
  update:(change:Partial<Pick<Preferences,'mode'|'map'>>)=>void;
  arrange:(columns?:boolean)=>void;
};
export function ErdHeaderTools({mode,map,update,arrange}:DiagramTools){
  const t=useT(),WireIcon=wireIcons[mode];
  return (
  <>
    <DropdownMenu align="start" trigger={<Button className="preview-action-btn erd-tool" size="sm" aria-label={t('erd.wireStyle')}>
      <Tooltip content={t('erd.wireStyle')}><span><WireIcon size={16}/><span className="erd-tool-label">{t('erd.wireStyle')}</span></span></Tooltip>
    </Button>}>
      {(Object.keys(wireIcons) as WireStyle[]).map(value=>{
        const Icon=wireIcons[value];
        return <MenuItem key={value} onSelect={()=>update({mode:value})}>
          <Icon size={16}/>{t('erd.'+value)}{value===mode&&<Check size={15}/>}
        </MenuItem>;
      })}
    </DropdownMenu>
    <DropdownMenu align="start" trigger={<Button className="preview-action-btn erd-tool" size="sm" aria-label={t('erd.arrangement')}>
      <Tooltip content={t('erd.arrangement')}><span><LayoutGrid size={16}/><span className="erd-tool-label">{t('erd.arrangement')}</span></span></Tooltip>
    </Button>}>
      <MenuItem onSelect={()=>arrange(true)}><Columns3 size={16}/>{t('erd.byColumns')}</MenuItem>
      <MenuItem onSelect={()=>arrange(false)}><Rows3 size={16}/>{t('erd.byRows')}</MenuItem>
      <MenuSeparator/>
      <MenuItem onSelect={()=>arrange()}><RotateCcw size={16}/>{t('erd.originalLayout')}</MenuItem>
    </DropdownMenu>
    <Tooltip content={t('erd.map')}><IconButton className="preview-icon-btn erd-map-toggle" size="sm" label={t('erd.map')} aria-pressed={map}
      onClick={()=>update({map:!map})}><MapIcon size={16}/></IconButton></Tooltip>
  </>
  );
}

export default function ErdView({onToolsChange,storageKey,diagram,view,dark,compact,embedded,jump,request,onZoomChange,groupColors,onGroupColorChange}:{
  onToolsChange:(tools:DiagramTools|null)=>void;
  storageKey?:string;
  diagram:Diagram;
  view:View;
  dark:boolean;
  compact?:boolean;
  embedded?:boolean;
  jump:ReturnType<typeof useSourceAction>;
  request?:{target:ErdTarget};
  onZoomChange?:(zoom:PreviewZoomHandle|null)=>void;
  groupColors:ReadonlyMap<string,string>;
  onGroupColorChange:(name:string,color?:string)=>void;
}){
  const t=useT();
  const rf=useRef<ReactFlowInstance<GraphNode,GraphEdge>|null>(null);
  const [remember,setRemember]=useViewState<number|null>(compact?'sqlInline':'sqlFull',null);
  const [scale,setScale]=useState(1);
  const [selected,setSelected]=useState<string[]>([]);
  const [picked,setPicked]=useState<Picked>();
  const [wires,setWires]=useState<number[]>([]);
  const [prefs,setPrefs]=useState(()=>readPreferences(storageKey));
  const {positions,mode,tableColors,minimums}=prefs;
  const [saveFailed,setSaveFailed]=useState(false);
  const dirty=useRef(false);
  const update=useCallback((change:Partial<Preferences>)=>{
    dirty.current=true;
    setPrefs(current=>({...current,...change}));
  },[]);
  useEffect(()=>{
    if(!dirty.current||!storageKey)return;
    dirty.current=false;
    try{localStorage.setItem(storageKey,JSON.stringify(prefs))}
    catch{setSaveFailed(true)}
  },[prefs,storageKey]);
  const groups=useMemo(()=>view.groups.map(group=>({...group,closed:prefs.closed?.includes(group.name)??group.closed})),[view.groups,prefs.closed]);
  function setGroups(change:(previous:View['groups'])=>View['groups']){
    update({closed:change(groups).filter(group=>group.closed).map(group=>group.name)});
  }

  const [hidden,setHidden]=useState<Set<string>>(()=>new Set());
  const [tableList,setTableList]=useState(false);
  const [menu,setMenu]=useState<Menu>();
  const [colorDraft,setColorDraft]=useState<{name:string;group:boolean;value:string}>();
  const colorLabel=colorDraft?t(colorDraft.group?'erd.groupColor':'erd.tableColor',{name:colorDraft.name}):'';
  function currentColor(name:string,group:boolean){
    return group?groupColors.get(name):tableColors?.[tableId(name)];
  }
  function applyColor(value?:string){
    if(!colorDraft)return;
    const {name,group}=colorDraft;
    if(group)onGroupColorChange(name,value);
    else{
      const colors={...tableColors};
      if(value)colors[tableId(name)]=value;
      else delete colors[tableId(name)];
      update({tableColors:colors});
    }
    setColorDraft(undefined);
  }
  const pending=useRef<string|null>(null);

  useEffect(()=>()=>{
    onZoomChange?.(null);
  },[onZoomChange]);
  useEffect(()=>{
    onZoomChange?.({
      scale,min:0.2,max:2,
      onZoomIn:()=>void rf.current?.zoomIn({duration:120}),
      onZoomOut:()=>void rf.current?.zoomOut({duration:120}),
      onReset:()=>void rf.current?.fitView({duration:160}),
    });
  },[scale,onZoomChange]);

  function changeVisibility(names:string[],visible:boolean){
    setHidden(previous=>{
      const next=new Set(previous);
      for(const name of names)if(visible)next.delete(name);else next.add(name);
      return next;
    });
  }
  function clear(){
    setPicked(undefined);
    setSelected([]);
    setWires([]);
  }
  function pick(target:ErdTarget,reveal=false){
    if('refs' in target){
      const refs=target.refs.map(index=>diagram.refs[index]).filter(Boolean);
      setWires(target.refs);
      setSelected([]);
      setPicked(undefined);
      if(reveal&&refs.length){
        const names=refs.flatMap(ref=>[ref.from,ref.to]);
        changeVisibility(names,true);
        setGroups(current=>current.map(group=>group.closed&&group.members.some(name=>names.includes(name))
          ?{...group,closed:false}:group));
        pending.current=refs[0].from;
      }
      return;
    }
    setWires([]);
    setPicked(target);
    setSelected([target.name]);
    if(reveal){
      changeVisibility([target.name],true);
      setGroups(current=>current.map(group=>group.closed&&group.members.includes(target.name)?{...group,closed:false}:group));
      pending.current=target.name;
    }
  }
  function sourceOf(target:ErdTarget){
    if('refs' in target){
      const ref=diagram.refs[target.refs[0]];
      return ref?.line?{line:ref.line,label:ref.from+' → '+ref.to}:undefined;
    }
    const table=diagram.tables.find(table=>table.name===target.name);
    const line=table?.columns.find(col=>col.name===target.column)?.line||table?.line;
    return line?{line,label:target.column?target.name+'.'+target.column:target.name}:undefined;
  }
  function go(target:ErdTarget){
    const spot=sourceOf(target);
    if(spot)jump.select(spot.line,spot.label);
  }
  function contextMenu(event:{preventDefault:()=>void;clientX:number;clientY:number},target:ErdTarget,edge?:GraphEdge){
    const spot=sourceOf(target);
    if(!spot)return;
    event.preventDefault();
    pick(target);
    setMenu({...spot,edge,x:event.clientX,y:event.clientY});
  }

  const highlight=useMemo(()=>wires.length?wires:diagram.refs.flatMap((ref,index)=>{
    const related=(name:string,columns:string[])=>selected.includes(name)&&(!picked?.column||columns.includes(picked.column));
    return related(ref.from,ref.fromColumns)||related(ref.to,ref.toColumns)?[index]:[];
  }),[diagram.refs,selected,picked,wires]);
  const commands:Commands={
    multi(name){
      setPicked(undefined);
      setWires([]);
      setSelected(previous=>previous.includes(name)?previous.filter(item=>item!==name):[...previous,name]);
    },
    select(target){pick(target);go(target)},
    move(name,x,y){
      const id=tableId(name),node=rf.current?.getNode(id);
      if(node)update({positions:{...positions,[id]:{x:node.position.x+x*12,y:node.position.y+y*12}}});
    },
    moveGroup(name,x,y){moveGroup(name,x*12,y*12)},
    group(name){
      const frame=graph.nodes.find(node=>node.id==='group:'+name&&node.type==='frame');
      if(frame){
        // Keep the expanded coordinates available when dragging a collapsed group.
        const next={...positions};
        for(const node of graph.nodes)if(node.type==='table')next[node.id]=node.position;
        next[frame.id]={x:frame.position.x+18,y:frame.position.y+40};
        update({positions:next});
      }
      setGroups(current=>current.map(group=>group.name===name?{...group,closed:!group.closed}:group));
    },
    chooseColor(name,group){
      setColorDraft({name,group,value:currentColor(name,group)??getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()});
    },
  };
  const commandsRef=useRef(commands);
  useLayoutEffect(()=>{commandsRef.current=commands});
  const handlers=useMemo<Commands>(()=>({
    multi:name=>commandsRef.current.multi(name),
    select:target=>commandsRef.current.select(target),
    move:(...args)=>commandsRef.current.move(...args),
    moveGroup:(...args)=>commandsRef.current.moveGroup(...args),
    group:name=>commandsRef.current.group(name),
    chooseColor:(name,group)=>commandsRef.current.chooseColor(name,group),
  }),[]);
  const visible=useMemo(()=>({...diagram,tables:diagram.tables.filter(table=>!hidden.has(table.name))}),[diagram,hidden]);
  const graph=useMemo(()=>graphFor({mode,diagram:visible,
    view:{...view,positions:{...view.positions,...positions},groups},selected,picked,highlight,
    commands:handlers,base:jump.base,inline:!!embedded,groupColors,tableColors,minimums}),
    [mode,visible,view,positions,groups,selected,picked,highlight,handlers,jump.base,embedded,groupColors,tableColors,minimums]);
  const [nodes,setNodes]=useState(graph.nodes);
  function moveGroup(name:string,dx:number,dy:number){
    const group=groups.find(group=>group.name===name);
    if(!group)return;
    const next={...positions};
    for(const id of ['group:'+name,...group.members.map(tableId)]){
      const origin=graph.nodes.find(node=>node.id===id)?.position||positions[id]||view.positions[id];
      if(origin&&!view.pinned.includes(id))next[id]={x:origin.x+dx,y:origin.y+dy};
    }
    update({positions:next});
  }
  const fitting=useRef(false);
  const arrange=useCallback((columns?:boolean)=>{
    fitting.current=true;
    update({positions:columns===undefined?{}:arrangeTables(diagram.tables,{...view,groups},columns),
      closed:columns===undefined?undefined:[]});
  },[diagram.tables,view,groups,update]);
  useEffect(()=>{
    if(!fitting.current)return;
    const frame=requestAnimationFrame(()=>{
      fitting.current=false;
      void rf.current?.fitView({padding:.16,maxZoom:1.1,duration:160});
    });
    return ()=>cancelAnimationFrame(frame);
  },[nodes]);
  useEffect(()=>{
    onToolsChange({mode,map:prefs.map,update,arrange});
    return ()=>onToolsChange(null);
  },[onToolsChange,mode,prefs.map,update,arrange]);
  const ref=menu?.edge?.data?.refs.length===1?diagram.refs[menu.edge.data.refs[0]]:undefined;
  const ends=menu?.edge?.data?.ends;
  useLayoutEffect(()=>setNodes(graph.nodes),[graph.nodes]);
  useEffect(()=>{
    const name=pending.current;
    if(!name)return;
    const node=nodes.find(node=>node.id===tableId(name));
    if(!node)return;
    const frame=requestAnimationFrame(()=>{
      pending.current=null;
      const flow=rf.current;
      if(flow)void flow.setCenter(node.position.x+(node.width||0)/2,node.position.y+(node.height||0)/2,
        {zoom:Math.max(flow.getZoom(),0.75),duration:150});
    });
    return ()=>cancelAnimationFrame(frame);
  },[nodes]);

  const requestRef=useRef(pick);
  useLayoutEffect(()=>{requestRef.current=pick});
  useEffect(()=>{
    if(request)requestRef.current(request.target,true);
  },[request]);

  return <div className={'sql-canvas erd'+(compact?' md-sql-canvas':'')}>
    <div className="erd-main">
      <Tooltip content={t('erd.tables')}><IconButton className="erd-tables-toggle" size="sm" label={t('erd.tables')}
        aria-expanded={tableList} onClick={()=>setTableList(value=>!value)}>
        {tableList?<ChevronRight size={17}/>:<ChevronLeft size={17}/>}
      </IconButton></Tooltip>
      <div className="erd-stage" style={{'--erd-label-size':Math.min(16,Math.max(5,9/scale))+'px'} as CSSProperties} onMouseDownCapture={event=>{
        if(event.button===1)event.preventDefault();
      }} onContextMenu={event=>{
        const element=event.target instanceof Element?event.target:null;
        const table=element?.closest<HTMLElement>('[data-sql-name]');
        if(!table?.dataset.sqlName||table.closest('.erd-cluster'))return;
        const column=element?.closest<HTMLElement>('[data-sql-column]')?.dataset.sqlColumn;
        contextMenu(event,{name:table.dataset.sqlName,column});
      }}>
        <ReactFlow<GraphNode,GraphEdge> nodes={nodes} edges={graph.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          colorMode={dark?'dark':'light'} fitView fitViewOptions={{padding:.16,minZoom:remember||.2,maxZoom:remember||1.1}}
          minZoom={.2} maxZoom={2} proOptions={{hideAttribution:true}}
          panOnDrag={[1]} panOnScroll panOnScrollMode={PanOnScrollMode.Vertical} panActivationKeyCode={null}
          zoomOnScroll={false} zoomActivationKeyCode={['Control','Meta']} zoomOnDoubleClick={false}
          selectionOnDrag selectionKeyCode={null} selectionMode={SelectionMode.Partial} deleteKeyCode={null}
          autoPanOnSelection={false} autoPanOnNodeDrag={false}
          nodesConnectable={false} nodeDragThreshold={4}
          onInit={instance=>{rf.current=instance;setScale(instance.getZoom())}}
          onMove={(_,next)=>setScale(next.zoom)} onMoveEnd={(_,next)=>setRemember(next.zoom)}
          onNodesChange={changes=>{
            setNodes(current=>{
              const next=applyNodeChanges(changes,current);
              for(const change of changes){
                if(change.type!=='position'||!change.position)continue;
                const frame=current.find(node=>node.id===change.id&&node.type==='frame');
                if(!frame)continue;
                const members=groups.find(g=>g.name===frame.data.table.name)?.members||[];
                const dx=change.position.x-frame.position.x,dy=change.position.y-frame.position.y;
                for(const [i,node] of next.entries())if(members.includes(node.data.table.name)&&node.type==='table'){
                  next[i]={...node,position:{x:node.position.x+dx,y:node.position.y+dy}};
                }
              }
              return next;
            });
            const selects=changes.filter(change=>change.type==='select');
            if(!selects.length)return;
            setPicked(undefined);
            setWires([]);
            setSelected(current=>{
              const next=new Set(current);
              for(const change of selects){
                if(!change.id.startsWith('table:'))continue;
                const name=change.id.slice(6);
                if(change.selected)next.add(name);else next.delete(name);
              }
              return [...next];
            });
          }}
          onNodeDragStop={(_,node,items)=>{
            if(node.id.startsWith('group:')){
              const origin=graph.nodes.find(n=>n.id===node.id)!.position;
              moveGroup(node.id.slice(6),node.position.x-origin.x,node.position.y-origin.y);
            }else update({positions:{...positions,...Object.fromEntries([...items,node].map(item=>[item.id,item.position]))}});
          }}
          onEdgeClick={(_,edge)=>{
            const target={refs:edge.data?.refs||[]};
            pick(target);
            go(target);
          }}
          onEdgeContextMenu={(event,edge)=>contextMenu(event,{refs:edge.data?.refs||[]},edge)}
          onPaneClick={clear}>
          <Background gap={22}/>
          {prefs.map&&<MiniMap<GraphNode> position="bottom-right" ariaLabel={t('erd.map')} pannable zoomable
            nodeColor={node=>tableColors?.[node.id]||(node.selected?'var(--accent)':'var(--body)')}
            nodeComponent={MapTable} style={{width:166,height:102}} bgColor="var(--surface)"
            maskColor="color-mix(in srgb,var(--soft) 55%,transparent)" maskStrokeColor="var(--accent)" maskStrokeWidth={1.5}/>}
        </ReactFlow>
        {saveFailed&&<Toast message={t('memory.error')} onClose={()=>setSaveFailed(false)}/>}
        {selected.length>1&&<output className="erd-selection-count">{t('erd.selectedCount',{count:selected.length})}</output>}
        {!visible.tables.length&&<p className="erd-canvas-empty">{t(diagram.tables.length?'erd.none':'erd.empty')}</p>}
      </div>
      {tableList&&<ErdTableList tables={diagram.tables} groups={groups} hidden={hidden} selected={selected}
        focus={name=>{pick({name},true);go({name})}} visibility={changeVisibility}/>}
    </div>
    {menu&&<ContextMenu x={menu.x} y={menu.y} label={menu.label} onClose={()=>setMenu(undefined)}>
      {ref&&ends&&(['from','to'] as const).map(side=>{
        if(!ends[side].endsWith('*'))return null;
        const key=ends.key+side;
        const next=ends[side]==='0..*'?'1..*':'0..*';
        return <MenuItem key={side} onSelect={()=>update({minimums:{...minimums,[key]:next==='1..*'}})}>
          <Route size={15}/>{t('erd.setMany',{name:ref[side],value:next})}
        </MenuItem>;
      })}
      <MenuItem onSelect={()=>jump.open(menu.line)}><FileCode2 size={15}/>{t('editor.goSource')}</MenuItem>
    </ContextMenu>}
    {colorDraft&&<ErdDialog compact title={colorLabel} close={()=>setColorDraft(undefined)}>
      <ColorPicker label={colorLabel} value={colorDraft.value}
        onValueChange={value=>setColorDraft({...colorDraft,value})}/>
      <div className="utility-footer">
        <Button variant="ghost" disabled={!currentColor(colorDraft.name,colorDraft.group)} onClick={()=>applyColor()}>{t('common.reset')}</Button>
        <Button onClick={()=>setColorDraft(undefined)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={()=>applyColor(colorDraft.value)}>{t('common.apply')}</Button>
      </div>
    </ErdDialog>}
  </div>;
}

