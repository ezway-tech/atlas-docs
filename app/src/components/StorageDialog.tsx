'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {UtilityHeader} from './ui/utility-header';
import {RefreshCw,HardDrive,Info,Brush,History,Trash2,FileSearch,Eye,Save,RotateCcw,ChevronLeft,ChevronRight,Link2,Folder,FileText,Paperclip,FileClock,Clock3,Inbox,CircleCheck,CheckCheck,X,Search,File,TriangleAlert} from 'lucide-react';
import {formatBytes} from '@/lib/backup-policy';
import {HISTORY_CEILING} from '@/lib/history-policy';
import type {HistoryPolicy} from '@/lib/types';
import {Tooltip} from './Tooltip';
import {Button,Checkbox,IconButton,Input} from './ui/controls';
import {ConfirmDialog,Dialog} from './ui/dialog';
import {Collapsible,Tabs} from './ui/patterns';
import type {TranslateParams} from '@/lib/i18n/translate';
import {formatLimitFieldError,mibText,parseMib,parsePositiveInt} from './limit-fields';
import {useApiError,useLocale} from './LocaleProvider';
import {atlasJson} from '@/lib/atlas-client';

type Group={bytes:number;files:number};
type Stats={scannedAt:string;totalBytes:number;totalFiles:number;complete:boolean;documents:Group;history:Group;historyMeta:Group;observed:Group;attachments:Group;database:Group;unusual:{path:string;bytes:number}[];errors:{path:string;message:string}[];warnings:{level:'warn'|'block';key:string;params:Record<string,string|number>}[]};
type Candidate={id:string;kind:'asset'|'temp';group:'history'|'unreferenced'|'temp';size:number;reason:string;filename?:string;recent?:boolean};
type Scan={metadata:string[];largest:{name:string;size:number}[];duplicates:string[][];broken:string[];empty:string[];scannedAt:string;uncertain:boolean;candidates:Candidate[];orphans:{name:string;bytes:number}[];missing:{id:string;filename:string}[]};
type Usage={folders:{title:string}[];docs:{title:string}[];comments:{docId:string}[];history:{docId:string;version:string}[];uncertain:boolean};
type HistoryRow={remove:number;removeBytes:number;overBytes:number};
type CleanupResult={deleted:string[];skipped:{id:string;reason:string}[];failed:{id:string;error:string}[];freedBytes:number};
type PreviewNote={key:string;main:string;sub?:string;error?:boolean};

const pageSize=20;
function fileName(item:Candidate){return item.filename||item.id;}
async function api<T>(url:string,init?:RequestInit):Promise<T>{return atlasJson<T>(url,init);}
function previewHistoryMessage(t:(key:string,params?:TranslateParams)=>string,rows:{docs:HistoryRow[]}){
 const versions=rows.docs.reduce((sum,row)=>sum+row.remove,0);
 const affected=rows.docs.reduce((sum,row)=>sum+row.removeBytes,0);
 const over=rows.docs.reduce((sum,row)=>sum+row.overBytes,0);
 const sub=t('history.preview.applyOnSave');
 if(!versions)return {main:t('history.preview.noneOverLimit'),sub};
 let main=t('history.preview.summary',{versions,docs:rows.docs.length,affected:formatBytes(affected)});
 if(over)main+=t('history.preview.protectedKept',{over:formatBytes(over)});
 return {main,sub};
}

export default function StorageDialog({onClose,draft,onRestored}:{onClose:()=>void;draft?:boolean;onRestored?:()=>void}){
 const {t,formatDateTime}=useLocale();
 const apiError=useApiError();
 const kindLabel=(kind:Candidate['kind'])=>kind==='temp'?t('storage.cleanup.kind.temp'):t('storage.cleanup.kind.attachment');
 const groupLabel=(group:Candidate['group'])=>group==='history'?t('storage.cleanup.group.history'):group==='temp'?t('storage.cleanup.group.temp'):t('storage.cleanup.group.unreferenced');
 const countLabel=t('limits.label.historyCount');
 const bytesLabel=t('limits.label.historyBytes');
 const [stats,setStats]=useState<Stats|null>(null);
 const [statsError,setStatsError]=useState('');
 const [statsLoading,setStatsLoading]=useState(true);
 const [settingsError,setSettingsError]=useState('');
 const [settingsLoading,setSettingsLoading]=useState(true);
 const [tab,setTab]=useState('files');
 const [detailsOpen,setDetailsOpen]=useState(false);
 const [scanState,setScanState]=useState<'idle'|'scanning'|'done'|'error'>('idle');
 const [scanError,setScanError]=useState('');
 const [scan,setScan]=useState<Scan|null>(null);
 const [page,setPage]=useState(0);
 const [picked,setPicked]=useState<string[]>([]);
 const [confirm,setConfirm]=useState(false);
 const [deleting,setDeleting]=useState(false);
 const [result,setResult]=useState<CleanupResult|null>(null);
 const [usage,setUsage]=useState<{id:string;text:string}|null>(null);
 const [saved,setSaved]=useState<HistoryPolicy|null>(null);
 const [historyCount,setHistoryCount]=useState('');
 const [historyMib,setHistoryMib]=useState('');
 const [previewNote,setPreviewNote]=useState<PreviewNote|null>(null);
 const [savedNote,setSavedNote]=useState('');
 const [discard,setDiscard]=useState(false);
 const deleteLock=useRef(false);
 const taskRef=useRef('');
 const [task,setTask]=useState('');
 const statsGen=useRef(0);
 const settingsGen=useRef(0);
 const scanGen=useRef(0);
 const previewGen=useRef(0);
 const appliedRef=useRef({count:'',mib:''});
 const historyCountRef=useRef('');
 const historyMibRef=useRef('');
 const count=parsePositiveInt(historyCount,HISTORY_CEILING.maxCount,countLabel);
 const bytes=parseMib(historyMib,HISTORY_CEILING.maxBytes,bytesLabel);
 const dirty=!!saved&&count.value!==undefined&&bytes.value!==undefined&&(count.value!==saved.maxCount||bytes.value!==saved.maxBytes);
 const invalid=(historyCount!==''&&count.value===undefined)||(historyMib!==''&&bytes.value===undefined);
 const unsaved=!!saved&&(historyCount!==String(saved.maxCount)||historyMib!==mibText(saved.maxBytes));
 const valueKey=count.value!==undefined&&bytes.value!==undefined?`${count.value}|${bytes.value}`:'';
 const previewStale=!!previewNote&&previewNote.key!==valueKey;
 const [trash,setTrash]=useState<{id:string;name:string;at:number;kind:'asset'|'doc'|'temp'|'folder'}[]>();
 const [trashError,setTrashError]=useState('');
 const [restoring,setRestoring]=useState(false);
 const trashGeneration=useRef(0);
 const [refreshRun,setRefreshRun]=useState(0);
 // Warm the list while the first tab is open. Keep the previous rows during revalidation.
 useEffect(()=>{
  const gen=++trashGeneration.current;
  setTrashError('');
  void api<NonNullable<typeof trash>>('/api/storage/trash')
   .then(rows=>{if(gen===trashGeneration.current)setTrash(rows);})
   .catch(e=>{if(gen===trashGeneration.current)setTrashError(apiError(e));});
  return()=>{trashGeneration.current++;};
 },[tab==='trash',result,apiError]);
 async function recover(id:string){
  trashGeneration.current++;setRestoring(true);setTrashError('');
  try{
   await api('/api/storage/trash',{method:'POST',body:JSON.stringify({id})});
   setTrash(list=>list?.filter(row=>row.id!==id));setScan(null);setScanState('idle');setPicked([]);setResult(null);
   await loadStats(true);onRestored?.();
  }catch(e){setTrashError(apiError(e));}finally{setRestoring(false);}
 }
 const busy=restoring||task!==''||deleting;
 const selectable=(scan?.candidates||[]).filter(item=>item.group!=='history'&&!item.recent&&!draft);
 const protectedRows=(scan?.candidates||[]).filter(item=>item.group==='history');
 const selectableBytes=selectable.reduce((sum,item)=>sum+item.size,0);
 const pages=Math.max(1,Math.ceil(selectable.length/pageSize));
 const safePage=Math.min(page,pages-1);
 const pageItems=selectable.slice(safePage*pageSize,(safePage+1)*pageSize);
 const pageIds=pageItems.map(item=>item.id);
 const pageAll=pageIds.length>0&&pageIds.every(id=>picked.includes(id));
 const selectedBytes=selectable.filter(item=>picked.includes(item.id)).reduce((sum,item)=>sum+item.size,0);
 useEffect(()=>{void loadStats();void loadSettings();return ()=>{document.querySelector<HTMLElement>('.tools-trigger')?.focus();};},[]);
 function begin(name:string){if(taskRef.current||deleteLock.current)return false;taskRef.current=name;setTask(name);return true;}
 function finish(name:string,gen:number,current:number){if(gen!==current||taskRef.current!==name)return;taskRef.current='';setTask('');}
 function writeCount(value:string){historyCountRef.current=value;setHistoryCount(value);setSavedNote('');}
 function applyHistory(policy:HistoryPolicy){
  const nextCount=String(policy.maxCount),nextMib=mibText(policy.maxBytes);
  setSaved(policy);
  if(historyCountRef.current===appliedRef.current.count){historyCountRef.current=nextCount;setHistoryCount(nextCount);}
  if(historyMibRef.current===appliedRef.current.mib){historyMibRef.current=nextMib;setHistoryMib(nextMib);}
  appliedRef.current={count:nextCount,mib:nextMib};
 }
 async function loadStats(refresh=false){
  if(refresh)setRefreshRun(n=>n+1);
  const gen=++statsGen.current;setStatsError('');setStatsLoading(true);
  try{const next=await api<Stats>('/api/storage'+(refresh?'?refresh=1':''));if(gen!==statsGen.current)return;setStats(next);}
  catch(e){if(gen!==statsGen.current)return;setStatsError((e as Error).message);}
  finally{if(gen===statsGen.current)setStatsLoading(false);}
 }
 async function loadSettings(){
  const gen=++settingsGen.current;setSettingsError('');setSettingsLoading(true);
  try{const settings=await api<{history?:HistoryPolicy}>('/api/settings');if(gen!==settingsGen.current)return;if(settings.history)applyHistory(settings.history);}
  catch(e){if(gen!==settingsGen.current)return;setSettingsError((e as Error).message);}
  finally{if(gen===settingsGen.current)setSettingsLoading(false);}
 }
 function requestClose(){if(busy)return;if(unsaved)setDiscard(true);else onClose();}
 async function runScan(){
  if(!begin('scan'))return;const gen=++scanGen.current;setScanState('scanning');setScanError('');setResult(null);setPicked([]);setPage(0);setUsage(null);
  try{const next=await api<Scan>('/api/storage/scan',{method:'POST'});if(gen!==scanGen.current)return;setScan(next);setScanState('done');}
  catch(e){if(gen!==scanGen.current)return;setScan(null);setScanState('error');setScanError((e as Error).message);}
  finally{finish('scan',gen,scanGen.current);}
 }
 async function showUsage(id:string){
  setUsage({id,text:t('storage.usage.loading')});
  try{const data=await api<Usage>('/api/media/'+encodeURIComponent(id)+'/usage');const places=[...data.docs.map(item=>t('storage.usage.doc',{title:item.title})),...data.folders.map(item=>t('storage.usage.cover',{title:item.title})),...data.comments.map(item=>t('storage.usage.comment',{docId:item.docId})),...data.history.map(item=>t('storage.usage.history',{docId:item.docId}))];setUsage({id,text:places.length?places.join(' · '):(data.uncertain?t('storage.usage.uncertain'):t('storage.usage.none'))});}
  catch(e){setUsage({id,text:apiError(e)});}
 }
 async function remove(){
  if(!scan||deleteLock.current)return;deleteLock.current=true;setConfirm(false);setDeleting(true);
  try{const done=await api<CleanupResult>('/api/storage/cleanup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scannedAt:scan.scannedAt,ids:picked})});setResult(done);setScan(null);setScanState('idle');setPicked([]);await loadStats(true);}
  catch(e){setScanError((e as Error).message);setScanState('error');}
  finally{deleteLock.current=false;setDeleting(false);}
 }
 async function previewHistory(){
  if(count.value===undefined||bytes.value===undefined||!begin('preview'))return;
  const sent={maxCount:count.value,maxBytes:bytes.value},sentKey=`${sent.maxCount}|${sent.maxBytes}`,gen=++previewGen.current;
  setPreviewNote(null);
  try{const rows=await api<{docs:HistoryRow[]}>('/api/history?preview=1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(sent)});if(gen!==previewGen.current)return;setPreviewNote({key:sentKey,...previewHistoryMessage(t,rows)});}
  catch(e){if(gen!==previewGen.current)return;setPreviewNote({key:sentKey,main:(e as Error).message,error:true});}
  finally{finish('preview',gen,previewGen.current);}
 }
 async function saveHistory(){
  if(count.value===undefined||bytes.value===undefined||!begin('save'))return;
  const sentCount=historyCountRef.current,sentMib=historyMibRef.current;
  setSettingsError('');
  try{
   const history={maxCount:count.value,maxBytes:bytes.value};
   const next=await api<{history?:HistoryPolicy}>('/api/settings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({history})});
   const policy=next.history||history;
   const nextCount=String(policy.maxCount),nextMib=mibText(policy.maxBytes);
   const countKept=historyCountRef.current===sentCount,mibKept=historyMibRef.current===sentMib;
   setSaved(policy);
   if(countKept){historyCountRef.current=nextCount;setHistoryCount(nextCount);}
   if(mibKept){historyMibRef.current=nextMib;setHistoryMib(nextMib);}
   appliedRef.current={count:nextCount,mib:nextMib};
   setPreviewNote(null);
   if(countKept&&mibKept)setSavedNote(t('storage.history.savedNote'));
  }catch(e){setSettingsError((e as Error).message);}
  finally{finish('save',1,1);}
 }
 const historyBytes=stats?stats.history.bytes+stats.historyMeta.bytes+stats.observed.bytes:0;
 const systemBytes=stats?stats.totalBytes-(stats.documents.bytes+historyBytes+stats.attachments.bytes):0;
 const groups=stats?[
  {key:'storage.group.documents',tone:'doc',bytes:stats.documents.bytes},
  {key:'storage.group.attachments',tone:'files',bytes:stats.attachments.bytes},
  {key:'storage.group.history',tone:'history',bytes:historyBytes},
  ...(systemBytes>0?[{key:'storage.group.other',tone:'system',bytes:systemBytes}]:[])
 ]:[];
 const scanLabel=scanState==='scanning'?t('storage.scan.scanning'):scanState==='error'?t('storage.scan.rescan'):t('storage.scan.run');
 const fileFooter=scanState==='done'
  ?<div className="utility-footer storage-footer scan-footer"><Tooltip content={t('storage.scan.rescan')}><Button variant="secondary" aria-label={t('storage.scan.rescan')} disabled={busy} onClick={()=>void runScan()}><RefreshCw size={16}/><span>{t('storage.scan.rescan')}</span></Button></Tooltip>{!!selectable.length&&<div className="storage-footer-end"><span>{t('storage.selectedSummary',{count:picked.length,bytes:formatBytes(selectedBytes)})}</span><Button variant="danger" disabled={busy||!picked.length} onClick={()=>setConfirm(true)}><Trash2 size={16}/>{t('storage.delete.button')}</Button></div>}</div>
  :<div className="utility-footer storage-footer"><div className="storage-footer-end"><Button variant="primary" disabled={busy} onClick={()=>void runScan()}><FileSearch size={16}/>{scanLabel}</Button></div></div>;
 const historyFooter=<div className="utility-footer storage-footer"><div className="storage-footer-end"><Button variant="secondary" disabled={busy||count.value===undefined||bytes.value===undefined} onClick={()=>void previewHistory()}><Eye size={16}/>{t('storage.history.preview')}</Button><Button variant="primary" disabled={busy||!dirty||invalid} onClick={()=>void saveHistory()}><Save size={16}/>{t('storage.history.saveSettings')}</Button></div></div>;
 return <Dialog title={t('storage.dialog.title')} busy={busy} onEscape={requestClose} onOpenChange={v=>{if(!v)requestClose();}}><div className="modal utility-modal utility-tabbed storage-modal">
  <UtilityHeader icon={HardDrive} title={t('storage.dialog.title')} busy={busy} onClose={requestClose}/>
  <Tabs className="utility-tabs" label={t('storage.tabs.label')} value={tab} onValueChange={setTab} items={[
   {value:'files',label:<><Brush size={16}/>{t('storage.tabs.files')}</>,content:<div className="storage-pane">
  {statsError&&<p className="storage-block" role="alert">{statsError} <Button variant="ghost" onClick={()=>void loadStats(true)}>{t('common.retry')}</Button></p>}
  {statsLoading&&!stats&&!statsError&&<p role="status">{t('storage.loading.stats')}</p>}
  {stats&&<div className="usage-block"><div className="usage-overview"><div className="usage-line"><span>{t('storage.inUse')}</span><strong>{formatBytes(stats.totalBytes)}</strong><Button className="storage-details-link" onClick={()=>setDetailsOpen(true)}><Info size={15}/>{t('storage.viewDetails')}</Button></div><Tooltip content={t('storage.refresh')}><IconButton label={t('storage.refresh')} aria-busy={statsLoading} variant="ghost" disabled={statsLoading||busy} onClick={()=>void loadStats(true)}><RefreshCw key={refreshRun} className={refreshRun?'storage-refresh':''} size={16}/></IconButton></Tooltip></div>
   <div className="usage-bar" aria-hidden="true">{groups.map(item=>item.bytes>0&&<i key={item.key} className={'usage-'+item.tone} style={{width:(item.bytes/stats.totalBytes*100)+'%'}}/>)}</div>
   <ul className="storage-groups">{groups.map(item=><li key={item.key}><span><i aria-hidden="true" className={'usage-'+item.tone}/>{t(item.key)}</span><strong>{formatBytes(item.bytes)}</strong></li>)}</ul>
   {!stats.complete&&<p className="storage-block">{t('storage.scan.incomplete')}</p>}
   {!!stats.errors.length&&<p className="storage-block" role="alert">{t('storage.scan.readErrors',{count:stats.errors.length})}</p>}
   {!!stats.warnings.length&&<div className="storage-limits"><p className="storage-meta">{t('storage.backupLimitsTitle')}</p>{stats.warnings.map(item=>{const params={...item.params};if(typeof params.label==='string')params.label=t(params.label);const text=t(item.key,params);return <p key={text} className={item.level==='block'?'storage-block':'storage-warn'}>{text}</p>;})}</div>}
  </div>}

    {scanState==='scanning'&&<p role="status">{t('storage.scan.scanning')}</p>}
    {scanState==='error'&&<p className="storage-block" role="alert">{scanError}</p>}
    {deleting&&<p role="status">{t('storage.delete.running')}</p>}
    {result&&<div role="status"><p>{t('storage.delete.result',{count:result.deleted.length})}</p>{!!result.skipped.length&&<p>{t('storage.delete.skipped',{count:result.skipped.length})}</p>}{!!result.failed.length&&<p>{t('storage.delete.failed',{count:result.failed.length})}</p>}{(!!result.skipped.length||!!result.failed.length)&&<Collapsible summary={t('storage.delete.resultDetails')}><ul className="storage-list">{result.skipped.map(item=><li key={item.id}>{item.id}: {t(item.reason)}</li>)}{result.failed.map(item=><li key={item.id}>{item.id}: {apiError(new Error(item.error))}</li>)}</ul></Collapsible>}</div>}
    {scanState==='done'&&scan&&<>
     {draft&&<p role="alert">{t('maintenance.draft')}</p>}
     {scan.candidates.some(row=>row.recent)&&<p className="storage-meta">{t('maintenance.recent')}</p>}
     <div className="scan-findings">{[
      ['maintenance.metadata',scan.metadata],['maintenance.broken',scan.broken],['maintenance.duplicates',scan.duplicates.map(group=>group.join(' · '))],
      ['maintenance.empty',scan.empty],['maintenance.largest',scan.largest.map(item=>item.name+' · '+formatBytes(item.size))]
     ].map(([key,rows])=>Array.isArray(rows)&&!!rows.length&&<Collapsible className="scan-group" key={String(key)} summary={<>{t(String(key))}<span className="scan-count">{rows.length}</span></>}><ul className="storage-list">{rows.map((row,i)=><li key={i}>{row}</li>)}</ul></Collapsible>)}</div>
     {scan.uncertain&&<p className="storage-warn" role="alert">{t('storage.scan.uncertain')}</p>}
     {!selectable.length&&<p>{t('storage.scan.noneToClean')}</p>}
     {!!selectable.length&&<p className="cleanup-summary">{t('storage.scan.selectableSummary',{count:selectable.length,bytes:formatBytes(selectableBytes)})}</p>}
     {!!protectedRows.length&&<Collapsible className="history-used" summary={t('storage.cleanup.historyInUse',{count:protectedRows.length})}><ul className="storage-list">{protectedRows.map(item=><li key={item.id}><FileName name={fileName(item)}/><span className="storage-meta">{formatBytes(item.size)} · {kindLabel(item.kind)}</span></li>)}</ul></Collapsible>}
     {!!selectable.length&&<>
      <div className="cleanup-select"><label className="cleanup-page"><Checkbox checked={pageAll} onChange={e=>setPicked(list=>e.target.checked?[...new Set([...list,...pageIds])]:list.filter(id=>!pageIds.includes(id)))}/> {t('storage.select.page')}</label><Button size="sm" variant="ghost" onClick={()=>setPicked(selectable.map(item=>item.id))}><CheckCheck size={16}/>{t('storage.select.all',{count:selectable.length})}</Button><Button size="sm" variant="ghost" disabled={!picked.length} onClick={()=>setPicked([])}><X size={16}/>{t('storage.select.clear')}</Button></div>
      <ul className="storage-list">{pageItems.map(item=>{const name=fileName(item);const typeText=kindLabel(item.kind);const short=groupLabel(item.group);return <li key={item.id} className="cleanup-row"><label><Checkbox checked={picked.includes(item.id)} onChange={e=>setPicked(list=>e.target.checked?[...list,item.id]:list.filter(id=>id!==item.id))}/><FileName name={name}/></label><strong className="cleanup-size">{formatBytes(item.size)}</strong>{item.kind==='asset'&&<Tooltip content={t('storage.usage.view')}><IconButton size="sm" label={t('storage.usage.view')} variant="ghost" onClick={()=>void showUsage(item.id)}><Link2 size={16}/></IconButton></Tooltip>}<div className="cleanup-meta"><span className="storage-meta">{typeText}{short!==typeText?` · ${short}`:''}{item.recent?` · ${t('storage.cleanup.recentUpload')}`:''}</span><Collapsible className="cleanup-reason" summary={t('storage.reason.moreInfo')}><p>{t(item.reason)}</p></Collapsible></div>{usage?.id===item.id&&<p className="cleanup-usage">{usage.text}</p>}</li>;})}</ul>
      {pages>1&&<div className="cleanup-pager"><Button variant="ghost" disabled={safePage===0} onClick={()=>setPage(safePage-1)}><ChevronLeft size={16}/>{t('storage.pager.prev')}</Button><span>{t('storage.pager.pos',{page:safePage+1,pages})}</span><Button variant="ghost" disabled={safePage+1>=pages} onClick={()=>setPage(safePage+1)}>{t('storage.pager.next')}<ChevronRight size={16}/></Button></div>}
     </>}
     {(!!scan.missing.length||!!scan.orphans.length)&&<Collapsible summary={t('storage.diagnostics')}><ul className="storage-list">{scan.missing.map(item=><li key={item.id}>{t('storage.diagnostics.missing',{filename:item.filename})}</li>)}{scan.orphans.map(item=><li key={item.name}>{t('storage.diagnostics.orphan',{name:item.name,bytes:formatBytes(item.bytes)})}</li>)}</ul></Collapsible>}
    </>}
   </div>},
   {value:'history',label:<><History size={16}/>{t('storage.tabs.history')}</>,content:<div className="storage-pane storage-history-form">
    {settingsError&&<p className="storage-block" role="alert">{settingsError} <Button variant="ghost" onClick={()=>void loadSettings()}>{t('common.retry')}</Button></p>}
    {settingsLoading&&!saved&&!settingsError&&<p role="status">{t('storage.loading.settings')}</p>}
    {saved&&<>
     <div className="limit-row"><label htmlFor="history-limit" className="limit-label">{t('storage.history.keepMax')}</label><Input id="history-limit" className="limit-input" disabled={task==='save'} aria-label={t('storage.history.maxVersionsAria')} value={historyCount} inputMode="numeric" aria-invalid={!!count.error} aria-describedby={count.error?'history-count-error':undefined} onChange={e=>writeCount(e.target.value)}/><span className="limit-unit">{t('storage.history.versionsPerDoc')}</span></div>
     {count.error&&<p id="history-count-error" className="storage-block" role="alert">{formatLimitFieldError(t,count.error)}</p>}
     <p className="utility-note">{t('storage.history.applyOnSave')}</p>
     {previewStale&&<p>{t('storage.history.valuesChanged')}</p>}
     {!previewStale&&previewNote&&<div role={previewNote.error?'alert':'status'}><p>{previewNote.main}</p>{previewNote.sub&&<p className="storage-meta">{previewNote.sub}</p>}</div>}
     {savedNote&&<p className="utility-inline" role="status"><CircleCheck size={16}/>{savedNote}</p>}
    </>}
   </div>},
   {value:'trash',label:<><Trash2 size={16}/>{t('maintenance.trash')}</>,content:<div className="storage-pane">
    <Collapsible className="trash-policy" summary={<><Clock3 size={16}/>{t('maintenance.days')}</>}><p className="utility-note">{t('maintenance.retention')}</p></Collapsible>
    {trashError&&<p role="alert" className="storage-block">{trashError}</p>}
    {!trash&&!trashError&&<p role="status">{t('storage.loading.stats')}</p>}
    {trash?.length===0&&<p className="trash-empty"><Inbox size={30}/>{t('maintenance.none')}</p>}
    <ul className="storage-list">{trash?.map(row=>{
     const Icon={folder:Folder,doc:FileText,temp:FileClock,asset:Paperclip}[row.kind]||FileText;
     return <li className="trash-row" key={row.id}>
      <Icon size={18}/>
      <div><FileName name={row.name}/><small>{formatDateTime(row.at)}</small></div>
      <Button variant="secondary" size="sm" disabled={busy||draft} onClick={()=>void recover(row.id)}><RotateCcw size={15}/>{t('history.restore')}</Button>
     </li>;
    })}</ul>
    {draft&&<p>{t('maintenance.draft')}</p>}
   </div>},
  ]}/>
  {tab==='files'?fileFooter:tab==='history'?historyFooter:null}
  {detailsOpen&&stats&&<StorageDetails stats={stats} close={()=>setDetailsOpen(false)}/>}
  {confirm&&<ConfirmDialog title={t('storage.confirm.delete.title')} confirmLabel={t('storage.delete.button')} danger onCancel={()=>setConfirm(false)} onConfirm={()=>void remove()}><p>{t('storage.confirm.delete.body',{count:picked.length,bytes:formatBytes(selectedBytes)})}</p></ConfirmDialog>}
  {discard&&<ConfirmDialog title={t('dialogs.discardUnsaved.title')} confirmLabel={t('common.discardChanges')} danger onCancel={()=>setDiscard(false)} onConfirm={onClose}><p>{t('storage.confirm.discardHistory')}</p></ConfirmDialog>}
 </div></Dialog>;
}

function FileName({name}:{name:string}){
 return <Tooltip content={name} onlyOverflow><span className="cleanup-name" tabIndex={0}>{name}</span></Tooltip>;
}

function StorageDetails({stats,close}:{stats:Stats;close:()=>void}){
 const {t,formatDateTime,lowerText,locale}=useLocale();
 const [query,setQuery]=useState('');
 const term=lowerText(query.trim());
 const entries=useMemo(()=>{
  const collator=new Intl.Collator(locale,{numeric:true});
  const byPath=(a:{path:string},b:{path:string})=>collator.compare(a.path,b.path);
  return [...[...stats.errors].sort(byPath),...[...stats.unusual].sort(byPath)];
 },[stats,locale]);
 const matches=term?entries.filter(item=>lowerText(item.path).includes(term)):entries;
 const group=(value:Group)=>t(value.files===1?'storage.details.bytesAndFile':'storage.details.bytesAndFiles',{bytes:formatBytes(value.bytes),files:value.files});
 const facts=[
  ['updated',formatDateTime(stats.scannedAt)],['filesChecked',String(stats.totalFiles)],
  ['oldContent',group(stats.history)],['oldMeta',group(stats.historyMeta)],
  ['observed',group(stats.observed)],['db',formatBytes(stats.database.bytes)]
 ];
 return <Dialog title={t('storage.details.title')} onOpenChange={open=>{if(!open)close();}}>
  <div className="modal utility-modal storage-detail">
   <UtilityHeader icon={Info} title={t('storage.details.title')} onClose={close}/>
   <div className="storage-detail-body">
    <dl className="storage-facts">
     {facts.map(([key,value])=><div key={key}><dt>{t('storage.details.'+key)}</dt><dd>{value}</dd></div>)}
    </dl>
    {!!entries.length&&<Collapsible className="technical-files" summary={<>{t('storage.details.technical')}<span className="scan-count">{entries.length}</span></>}>
     <div className="technical-search">
      <Search size={16}/>
      <Input type="search" value={query} onChange={e=>setQuery(e.target.value)}
       aria-label={t('maintenance.findPath')} placeholder={t('maintenance.findPath')}/>
      {term&&<span role="status">{matches.length} / {entries.length}</span>}
     </div>
     {matches.length?<ul className="storage-list technical-list" tabIndex={0} aria-label={t('storage.details.technical')} key={term}>
      {matches.map((item,i)=><li key={i}>
       {'message' in item?<TriangleAlert size={15}/>:<File size={15}/>}
       <span>{item.path}</span>
       {'message' in item?<small className="storage-block">{item.message}</small>:<strong>{formatBytes(item.bytes)}</strong>}
      </li>)}
     </ul>:<p className="utility-note">{t('maintenance.noMatch')}</p>}
    </Collapsible>}
   </div>
  </div>
 </Dialog>;
}
