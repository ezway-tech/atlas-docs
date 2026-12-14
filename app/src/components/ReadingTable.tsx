'use client';
import TableChart from './TableChart';
import {useViewState} from './ViewMemory';
import React,{useState} from 'react';
import {Button,Checkbox,Input} from './ui/controls';
import {Select} from './ui/select';
import ExpandablePreview from './ExpandablePreview';
import {PreviewZoomStage,usePreviewZoom} from './PreviewZoom';
import {useLocale} from './LocaleProvider';

function cellText(node:React.ReactNode):string{
 if(typeof node==='string'||typeof node==='number')return String(node);
 if(React.isValidElement<{children?:React.ReactNode;alt?:string}>(node)){
  return node.type==='br'?' ':node.props.alt??cellText(node.props.children);
 }
 return Array.isArray(node)?node.map(cellText).join(''):'';
}

type Cell=React.ReactElement<{children?:React.ReactNode;rowSpan?:number;colSpan?:number}>;
function elements(children:React.ReactNode){return React.Children.toArray(children).filter(React.isValidElement) as Cell[];}
export default function ReadingTable({children}:{children:React.ReactNode}){
 const {t,lowerText,locale}=useLocale(),[mode,setMode]=useViewState('mode','grid');
 const zoom=usePreviewZoom();
 const sections=elements(children);
 const rows=(tag:string)=>sections.filter(s=>s.type===tag).flatMap(s=>elements(s.props.children).map(row=>elements(row.props.children)));
 const heads=rows('thead'),columns=heads[0]??[],body=rows('tbody');
 const simple=heads.length===1&&columns.length>0&&body.every(row=>row.length===columns.length)&&[columns,...body].every(row=>row.every(c=>!(Number(c.props.colSpan)>1||Number(c.props.rowSpan)>1)));
 const [panel,setPanel]=useState(''),[hiddenKeys,saveHidden]=useViewState<string[]>('hidden',[]);
 const [search,setSearch]=useState(''),[filterKey,saveColumn]=useViewState('filterKey',''),[filterValue,setFilter]=useViewState('filter','');
 const [direction,setOrder]=useViewState('direction','original'),[sortKey,saveSort]=useViewState('sortKey','');
 const labels=columns.map((cell,i)=>cellText(cell).trim()||'#'+(i+1));
 const seen=new Map<string,number>();
 const keys=labels.map(label=>{
  const n=seen.get(label)??0;seen.set(label,n+1);
  return JSON.stringify([label,n]);
 });
 const hidden=keys.flatMap((key,i)=>hiddenKeys.includes(key)?[i]:[]).slice(0,Math.max(0,keys.length-1));
 const setHidden=(indices:number[])=>saveHidden(indices.map(i=>keys[i]));
 const column=String(Math.max(0,keys.indexOf(filterKey))),sortColumn=String(Math.max(0,keys.indexOf(sortKey)));
 const setColumn=(value:string)=>{if(filterKey&&!keys.includes(filterKey))setFilter('');saveColumn(keys[Number(value)]);};
 const setSortColumn=(value:string)=>saveSort(keys[Number(value)]);
 const filter=keys.includes(filterKey)?filterValue:'';
 const order=keys.includes(sortKey)?direction:'original';
 const visible=columns.map((_,i)=>i).filter(i=>!hidden.includes(i));
 const query=lowerText(search.trim()),needle=lowerText(filter.trim());
 const matches=simple&&(query||needle)?body.filter(row=>
   (!needle||lowerText(cellText(row[Number(column)])).includes(needle))&&
   (!query||row.some(cell=>lowerText(cellText(cell)).includes(query)))
 ):body;
 const rowsShown=(()=>{
  if(!simple||order==='original')return matches;
  const collator=new Intl.Collator(locale,{numeric:true,sensitivity:'base'});
  const keys=matches.map(row=>{
   const text=cellText(row[Number(sortColumn)]).trim();
   const number=text.match(/^[\p{Sc}]?\s*([+-]?\d+(?:[.,]\d+)?)\s*([\p{L}%\p{Sc}]*)$/u);
   return {row,text,value:number?Number(number[1].replace(',','.')):NaN,unit:number?.[2]};
  });
  const filled=keys.filter(k=>k.text);
  const numeric=filled.every(k=>Number.isFinite(k.value)&&k.unit===filled[0].unit);
  return keys.sort((a,b)=>{
   if(!a.text||!b.text)return Number(!a.text)-Number(!b.text);
   return (order==='asc'?1:-1)*(numeric?a.value-b.value:collator.compare(a.text,b.text));
  }).map(k=>k.row);
 })();
 const toggle=(name:string)=>setPanel(panel===name?'':name);
 const options=labels.map((label,i)=>({value:String(i),label}));
 const actions=<>{simple&&<>
  <Select label={t('view.mode')} value={mode} onValueChange={setMode} options={['grid','record','transpose',...(columns.length>1?['chart']:[])].map(v=>({value:v,label:t(v==='chart'?'chart.title':'view.'+v)}))}/>
  {mode!=='chart'&&<Button className="preview-action-btn" aria-expanded={panel==='columns'} onClick={()=>toggle('columns')}>
   {t('view.columns')} {visible.length}/{columns.length}
  </Button>}
  <Button className="preview-action-btn" aria-expanded={panel==='filter'} onClick={()=>toggle('filter')}>
   {t('view.searchFilter')}{(query||needle)&&' '+rowsShown.length+'/'+body.length}
  </Button>
  <Button className="preview-action-btn" aria-expanded={panel==='sort'} onClick={()=>toggle('sort')}>
   {t('view.sort')}{order==='asc'?' ↑':order==='desc'?' ↓':''}
  </Button>
 </>}
</>;
 const tools=simple&&panel&&!(mode==='chart'&&panel==='columns')&&<div className="reading-table-tools">
  {panel==='sort'?<>
   <Select label={t('view.sortColumn')} value={sortColumn} onValueChange={v=>{setSortColumn(v);if(order==='original')setOrder('asc');}} options={options}/>
   {(['asc','desc','original'] as const).map(v=><Button key={v} size="sm" variant={order===v?'primary':'ghost'} aria-pressed={order===v} onClick={()=>{setSortColumn(sortColumn);setOrder(v);}}>{t(`view.${v}`)}</Button>)}
  </>:panel==='columns'?<>
   <Button variant="ghost" size="sm" disabled={!hidden.length} onClick={()=>setHidden([])}>{t('view.showAll')}</Button>
   {labels.map((label,i)=><label key={i}><Checkbox checked={!hidden.includes(i)} disabled={visible.length===1&&visible[0]===i}
    onChange={e=>setHidden(e.target.checked?hidden.filter(j=>j!==i):[...hidden,i])}/>{label}</label>)}
  </>:<>
   <Input type="search" aria-label={t('view.searchTable')} placeholder={t('view.searchTable')} value={search} onChange={e=>setSearch(e.target.value)}/>
   <Select label={t('view.filterColumn')} value={column} onValueChange={setColumn} options={options}/>
   <Input type="search" aria-label={t('view.contains')} placeholder={t('view.contains')} value={filter} onChange={e=>{setColumn(column);setFilter(e.target.value);}}/>
   <output>{rowsShown.length}/{body.length}</output>
   <Button variant="ghost" size="sm" onClick={()=>{setSearch('');setFilter('');setColumn('0');}}>{t('common.reset')}</Button>
  </>}
 </div>;
 const project=(row:Cell[])=>visible.map(i=>row[i]);
 return <ExpandablePreview title={t('editor.format.table')} actions={actions} zoom={zoom.handle} inlineResizable>{()=><>
  {tools}
  {simple&&!rowsShown.length&&(query||needle)?<div className="empty" role="status">{t('view.noRows')}</div>:
  simple&&mode==='chart'&&columns.length>1?<TableChart table={{labels,rows:rowsShown.map(row=>row.map(cellText))}} zoom={zoom}/>:
  <PreviewZoomStage mode="content" fluidContent scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale}>
   {mode==='record'&&simple?<div className="record-list">{rowsShown.map((row,i)=><dl key={i}>
    {visible.map(j=><React.Fragment key={j}><dt>{columns[j].props.children}</dt><dd>{row[j].props.children}</dd></React.Fragment>)}
   </dl>)}</div>:<div className="markdown-table-scroll reading-table" tabIndex={0}>
    {mode==='transpose'&&simple?<table><tbody>{visible.map(j=><tr key={j}><th scope="row">{columns[j].props.children}</th>
     {rowsShown.map((row,i)=><td key={i}>{row[j].props.children}</td>)}</tr>)}</tbody></table>:
     simple?<table><thead><tr>{project(columns)}</tr></thead><tbody>{rowsShown.map((row,i)=><tr key={i}>{project(row)}</tr>)}</tbody></table>:<table>{children}</table>}
   </div>}
  </PreviewZoomStage>}
 </>}</ExpandablePreview>;
}
