'use client';
import {useContext,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {ChevronLeft,ChevronRight,Copy,Download,Lock,Search,Unlock} from 'lucide-react';
import {separateLayout,type Diagram,type View} from '@/lib/erd';
import {useT} from './LocaleProvider';
import {Button,Collapsible,ContextMenu,IconButton,Input,MenuItem,Toast,Tooltip} from './ui';
import ExpandablePreview from './ExpandablePreview';
import type {PreviewZoomHandle} from './PreviewZoom';
import {SourceNavigation,useSourceAction} from './SourceNavigation';
import SourceEditor,{type EditorRef,type SourceSelection} from './SourceEditor';
import ErdView,{ErdHeaderTools,type DiagramTools,sourceTarget,type ErdTarget} from './ErdView';
import type {Picked} from './ErdGraph';
import {peekAtlasSession} from '@/lib/atlas-client';
import {ErdWorkspace,diagramRequest} from './ErdWorkspace';
import {ExportSql} from './ErdTools';
import PaneDivider from './PaneDivider';

type DbmlEdit={unlocked:boolean;onChange:(value:string)=>void;toggle:()=>void};
type Props={
  source:string;
  dark:boolean;
  embedded?:boolean;
  diagramOnly?:boolean;
  viewIndex?:number;
  canEditPreview?:boolean;
};
const blank:Diagram={tables:[],refs:[],dbml:'',warnings:[]};

export default function DbmlPreview({source:documentSource,dark,embedded,diagramOnly,viewIndex=0,canEditPreview}:Props){
  const t=useT();
  const [sourceVisible,setSourceVisible]=useState(true);
  const [locked,setLocked]=useState(true);
  const [draft,setDraft]=useState<{base:string;code:string}>();
  const source=canEditPreview&&draft?.base===documentSource?draft.code:documentSource;
  const edit:DbmlEdit|undefined=canEditPreview?{
    unlocked:!locked,
    onChange:code=>setDraft({base:documentSource,code}),
    toggle:()=>setLocked(value=>!value),
  }:undefined;
  const [width,setWidth]=useState(34);
  const [tools,setTools]=useState<DiagramTools|null>(null);
  const [zoom,setZoom]=useState<PreviewZoomHandle|null>(null);
  const [exportOpen,setExportOpen]=useState(false);
  const [groupColors,setGroupColors]=useState<ReadonlyMap<string,string>>(()=>new Map());
  const [result,setResult]=useState<{source:string;diagram:Diagram}>();
  const current=result?.source===source?result.diagram:undefined;
  const model=useMemo(()=>{
    if(!current||current.error)return null;
    const {layout}=separateLayout(source);
    const saved=layout.views[viewIndex]||layout.views[0];
    const declared=current.groups||[];
    const declaredMembers=new Set(declared.flatMap(group=>group.members));
    const groups:View['groups']=[
      ...declared.map(group=>({...group,closed:!!saved.groups.find(item=>item.name===group.name)?.closed})),
      ...saved.groups.filter(group=>!declared.some(item=>item.name===group.name))
        .map(group=>({...group,members:group.members.filter(name=>!declaredMembers.has(name)&&current.tables.some(table=>table.name===name))}))
        .filter(group=>group.members.length),
    ];
    const fields=new Set(current.tables.flatMap(table=>table.columns.map(column=>table.name+'\0'+column.name)));
    const logical=layout.logical.filter(ref=>ref.fromColumns.every(col=>fields.has(ref.from+'\0'+col))&&
      ref.toColumns.every(col=>fields.has(ref.to+'\0'+col)));
    return {layout,view:{...saved,groups},diagram:{...current,refs:[...current.refs,...logical]}};
  },[source,current,viewIndex]);

  useEffect(()=>{
    const abort=new AbortController();
    const timer=setTimeout(()=>{
      diagramRequest(source,'dbml',undefined,false,abort.signal).then(diagram=>{
        if(abort.signal.aborted)return;
        // Validate the view comment as well as the DBML body.
        if(!diagram.error)separateLayout(source);
        setResult({source,diagram});
      }).catch(error=>{
        if(abort.signal.aborted)return;
        const message=String((error as Error).message);
        setResult({source,diagram:{...blank,error:message,issues:[{message}]}});
      });
    },170);
    return ()=>{clearTimeout(timer);abort.abort()};
  },[source]);

  const showCode=!diagramOnly&&sourceVisible;
  function changeGroupColor(name:string,color?:string){
    setGroupColors(previous=>{
      const next=new Map(previous);
      if(color)next.set(name,color);else next.delete(name);
      return next;
    });
  }
  const actions=<span className="erd-preview-actions">
    <Button className="preview-action-btn" size="sm" disabled={!model?.diagram.tables.length}
      onClick={()=>setExportOpen(true)}><Download size={15}/>{t('erd.export')}</Button>
    {tools&&<ErdHeaderTools {...tools}/>}
  </span>;
  return <>
    <ExpandablePreview title="DBML" actions={actions} zoom={zoom??undefined} inlineResizable={embedded} pauseInline>
      {expanded=><DbmlSurface source={source} dark={dark} embedded={embedded} diagramOnly={diagramOnly}
        edit={edit} expanded={expanded} showCode={showCode} setSourceVisible={setSourceVisible} width={width}
        resize={setWidth} current={current} model={model} onToolsChange={setTools} onZoomChange={setZoom}
        groupColors={groupColors} onGroupColorChange={changeGroupColor}/>}
    </ExpandablePreview>
    {exportOpen&&model&&<ExportSql diagram={model.diagram} layout={model.layout} close={()=>setExportOpen(false)}/>}
  </>;
}

function DbmlSurface({source,dark,embedded,diagramOnly,edit,expanded,showCode,setSourceVisible,width,resize,current,model,onToolsChange,onZoomChange,groupColors,onGroupColorChange}:{
  source:string;
  dark:boolean;
  embedded?:boolean;
  diagramOnly?:boolean;
  edit?:DbmlEdit;
  expanded:boolean;
  showCode:boolean;
  setSourceVisible:(visible:boolean)=>void;
  width:number;
  resize:(width:number)=>void;
  current?:Diagram;
  model:{diagram:Diagram;view:View}|null;
  onToolsChange:(tools:DiagramTools|null)=>void;
  onZoomChange:(zoom:PreviewZoomHandle|null)=>void;
  groupColors:ReadonlyMap<string,string>;
  onGroupColorChange:(name:string,color?:string)=>void;
}){
  const t=useT();
  const parent=useContext(SourceNavigation);
  const root=useRef<HTMLDivElement|null>(null);
  const editor=useRef<EditorRef|null>(null);
  const ready=useRef(false);
  const queuedLine=useRef<{line:number;column?:number}|undefined>(undefined);
  const [requested,setRequested]=useState<{target:ErdTarget}>();
  const [menu,setMenu]=useState<{x:number;y:number;target?:ErdTarget;text:string}>();
  const [copyNotice,setCopyNotice]=useState('');
  const [query,setQuery]=useState('');
  const [active,setActive]=useState(0);

  function go(line:number,column?:number){
    if(diagramOnly){parent?.go(line,column);return}
    if(showCode&&ready.current){editor.current?.revealLine(line,column);return}
    queuedLine.current={line,column};
    setSourceVisible(true);
  }
  useEffect(()=>{
    if(!showCode)ready.current=false;
  },[showCode]);

  const nav={base:parent?.base,split:true,go};
  const visibility=t(showCode?'erd.hideCode':'erd.showCode');
  const search=query.trim().toLowerCase();
  const results:Picked[]=search?(model?.diagram.tables||[]).filter(table=>table.name.toLowerCase().includes(search))
    .slice(0,30).map(table=>({name:table.name})):[];
  function select(target:ErdTarget){
    setRequested({target});
    setQuery('');
    setActive(0);
    if('name' in target){
      const line=model?.diagram.tables.find(table=>table.name===target.name)?.line;
      if(line)go(line);
    }
  }
  function sourceMenu(selection:SourceSelection){
    const target=model&&sourceTarget(model.diagram,selection.line,selection.endLine,selection.text);
    if(target||selection.text)setMenu({x:selection.x,y:selection.y,target:target??undefined,text:selection.text});
  }
  async function copySelection(text:string){
    try{
      await navigator.clipboard.writeText(text);
      setCopyNotice(t('common.copied'));
    }catch{
      setCopyNotice(t('erd.copyFailed'));
    }
  }
  const issues=current?.issues?.length?current.issues:current?.error?[{message:current.error}]:[];
  const issueLabel=issues.length===1?t('erd.singleIssue'):t('erd.issueCount',{count:issues.length});
  const status=!current?t('erd.checking'):issues.length?issueLabel:t('erd.syntaxOk');
  const lockLabel=edit?.unlocked?t('erd.lockCode'):t('erd.unlockCode');
  return <SourceNavigation.Provider value={nav}>
    <div ref={root} className={'artifact-content structured-content dbml-content'+(showCode?' is-split':'')+(embedded?' embedded':'')}
      style={{'--dbml-source-size':width+'fr','--dbml-diagram-size':(100-width)+'fr'} as CSSProperties}>
      {showCode&&<>
        <div className="dbml-source-pane">
          <div className="dbml-source-tools">
            <div className="dbml-search" onBlur={event=>{
              if(!event.currentTarget.contains(event.relatedTarget))setQuery('');
            }}>
              <Search size={15} aria-hidden/>
              <Input aria-label={t('erd.searchTable')} placeholder={t('erd.searchTable')} value={query}
                onChange={event=>{setQuery(event.target.value);setActive(0)}}
                onKeyDown={event=>{
                  if(event.key==='Escape'&&query){event.stopPropagation();setQuery('')}
                  if(!results.length)return;
                  if(event.key==='ArrowDown'||event.key==='ArrowUp'){
                    event.preventDefault();
                    setActive((active+(event.key==='ArrowDown'?1:-1)+results.length)%results.length);
                  }
                  if(event.key==='Enter'){event.preventDefault();select(results[active]||results[0])}
                }}/>
              {!!search&&<div className="dbml-hits">
                {results.map((target,index)=><Button key={target.name} size="sm" variant="ghost"
                  data-active={index===active} onClick={()=>select(target)}>{target.name}</Button>)}
                {!results.length&&<small role="status">{t('erd.none')}</small>}
              </div>}
            </div>
            <Tooltip content={edit?lockLabel:t('erd.codeLocked')}>
              {edit?<IconButton className="dbml-lock" size="sm" label={lockLabel} aria-pressed={!edit.unlocked} onClick={edit.toggle}>
                {edit.unlocked?<Unlock size={15}/>:<Lock size={15}/>}
              </IconButton>:<span className="dbml-lock" role="img" aria-label={t('erd.codeLocked')}><Lock size={15}/></span>}
            </Tooltip>
          </div>
          <div className="dbml-source-editor">
            <SourceEditor value={source} lang="dbml" dark={dark} readOnly={!edit?.unlocked} height="100%"
              apiRef={editor} onChange={edit?.onChange||(()=>{})} onSourceMenu={sourceMenu}
              onReady={()=>{
                ready.current=true;
                const spot=queuedLine.current;
                const deep=!embedded?Number(new URLSearchParams(window.location.search).get('line')):0;
                if(spot){editor.current?.revealLine(spot.line,spot.column);queuedLine.current=undefined}
                else if(Number.isSafeInteger(deep)&&deep>0)editor.current?.revealLine(deep);
              }}/>
          </div>
          <footer className="dbml-status">
            <div className="dbml-counts">
              <span>{t('erd.tableCount',{count:model?.diagram.tables.length??0})}</span>
              <span>{t('erd.groupCount',{count:model?.view.groups.length??0})}</span>
            </div>
            {issues.length?<Collapsible className="dbml-issues" summary={status}>
              <div className="dbml-issue-list">
                {issues.map((issue,index)=><Button key={index} size="sm" variant="ghost" disabled={!issue.line}
                  onClick={()=>issue.line&&go(issue.line,issue.column)}>
                  {issue.line?'L'+issue.line+' · ':''}{issue.message}
                </Button>)}
              </div>
            </Collapsible>:<span role="status">{status}</span>}
          </footer>
        </div>
        <PaneDivider area={root} width={width} resize={resize} className="dbml-divider" min={22} max={70}/>
      </>}
      <div className="dbml-diagram-side">
        {!diagramOnly&&<Tooltip content={visibility}><IconButton className="dbml-code-toggle" size="sm" label={visibility}
          aria-expanded={showCode} onClick={()=>setSourceVisible(!showCode)}>
          {showCode?<ChevronLeft size={16}/>:<ChevronRight size={16}/>}
        </IconButton></Tooltip>}
        {model?<ErdCanvas diagram={model.diagram} dark={dark} view={model.view} embedded={embedded}
          compact={!!embedded&&!expanded} request={requested} source={source} onToolsChange={onToolsChange} onZoomChange={onZoomChange}
          groupColors={groupColors} onGroupColorChange={onGroupColorChange}/>:
          <div className="dbml-empty" role={issues.length?'alert':'status'}>{issues.length?status:t('erd.checking')}</div>}
      </div>
    </div>
    {menu&&<ContextMenu x={menu.x} y={menu.y} label={t(menu.target?'erd.findDiagram':'common.copy')} onClose={()=>setMenu(undefined)}>
      {menu.target&&<MenuItem onSelect={()=>menu.target&&select(menu.target)}><Search size={15}/>{t('erd.findDiagram')}</MenuItem>}
      <MenuItem disabled={!menu.text} onSelect={()=>void copySelection(menu.text)}><Copy size={15}/>{t('common.copy')}</MenuItem>
    </ContextMenu>}
    {copyNotice&&<Toast message={copyNotice} onClose={()=>setCopyNotice('')}/>}
  </SourceNavigation.Provider>;
}

function ErdCanvas({source,...props}:Omit<React.ComponentProps<typeof ErdView>,'jump'>&{source:string}){
  const jump=useSourceAction(source);
  const doc=useContext(ErdWorkspace)?.current?.id;
  const library=peekAtlasSession()?.libraryId;
  const storageKey=doc&&library&&library!=='unknown'
    ?'atlas:erd:v1:'+JSON.stringify([library,doc,jump.base,props.view.name]):undefined;
  return <ErdView key={storageKey} {...props} jump={jump} storageKey={storageKey}/>;
}

