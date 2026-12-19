'use client';
import {useEffect,useRef,useState} from 'react';
import {Archive,ArchiveRestore,Download,Eye,CalendarClock,FileArchive,Clock3,CircleCheck,Info,TriangleAlert} from 'lucide-react';
import {UtilityHeader} from './ui/utility-header';
import {FilePicker} from './ui/file-picker';
import {formatBytes} from '@/lib/backup-policy';
import {Select} from './ui/select';
import {Button} from './ui/controls';
import {ConfirmDialog,Dialog} from './ui/dialog';
import {Collapsible,Tabs} from './ui/patterns';
import {useApiError,useLocale} from './LocaleProvider';
import {atlasFetch,atlasJson} from '@/lib/atlas-client';

async function api<T>(url:string,init?:RequestInit):Promise<T>{return atlasJson<T>(url,init);}

export async function downloadBackup(progress?:(n:number)=>void){
 const check=await api<{ok:boolean;blockers:string[]}>('/api/backup?check=1');
 if(!check.ok)throw Error(check.blockers.join(' '));
 const resp=await atlasFetch('/api/backup');
 if(!resp.ok)throw Error((await resp.json()).error||resp.statusText);
 const size=Number(resp.headers.get('Content-Length'));
 let received=0;
 const stream=resp.body&&progress&&size?resp.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
  transform(chunk,controller){received+=chunk.byteLength;progress(Math.floor(received*100/size));controller.enqueue(chunk);}
 })):null;
 const url=URL.createObjectURL(await (stream?new Response(stream):resp).blob());
 const link=document.createElement('a');link.href=url;link.download='atlas-docs-backup.zip';link.click();
 setTimeout(()=>URL.revokeObjectURL(url),500);
 return 'backup.toast.downloaded';
}

export default function BackupDialog({onClose,pickRequest,onNotify}:{onClose:()=>void;pickRequest:number;onNotify:(message:string)=>void}){
 const {t,formatDateTime}=useLocale();
 const apiError=useApiError();
 const fileRef=useRef<HTMLInputElement>(null);
 const [tab,setTab]=useState(pickRequest?'restore':'export');
 const [selected,setSelected]=useState<File|null>(null);
 const pendingPick=useRef(pickRequest);

 const [task,setTask]=useState<''|'download'|'restore'|'save'>('');
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [progress,setProgress]=useState<number>();
 const [plan,setPlan]=useState<{days:number;last:number}>();
 const [summary,setSummary]=useState<{files:number;uncompressedBytes:number}>();
 const [preview,setPreview]=useState<{files:number;uncompressedBytes:number;paths:string[];empty:boolean}>();
 const [confirmFile,setConfirmFile]=useState<File|null>(null);
 const busy=task!=='';
 useEffect(()=>{
  void api<{days:number;last:number}>('/api/backup/schedule').then(setPlan).catch(e=>setError(apiError(e)));
  void api<{files:number;uncompressedBytes:number}>('/api/backup?check=1').then(setSummary).catch(e=>setError(apiError(e)));
 },[apiError]);
 async function changeSchedule(days:number){
  if(!plan||busy||days===plan.days)return;
  setPlan({...plan,days});
  setTask('save');setError('');
  try{setPlan(await api('/api/backup/schedule',{method:'POST',body:JSON.stringify({days})}));}
  catch(e){setError(apiError(e));setPlan(await api<{days:number;last:number}>('/api/backup/schedule').catch(()=>plan));}
  finally{setTask('');}
 }
 async function inspect(file:File){
  setTask('restore');setError('');
  try{setPreview(await api('/api/backup?preview=1',{method:'POST',headers:{'Content-Type':'application/zip'},body:file}));}
  catch(e){setError(apiError(e));}finally{setTask('');}
 }
 useEffect(()=>{
  if(pickRequest>0){pendingPick.current=pickRequest;setTab('restore');}
 },[pickRequest]);
 useEffect(()=>{
  if(tab==='restore'&&pendingPick.current&&fileRef.current){pendingPick.current=0;fileRef.current.click();}
 },[tab,pickRequest]);
 useEffect(()=>()=>{document.querySelector<HTMLElement>('.tools-trigger')?.focus();},[]);
 function requestClose(){if(!busy)onClose();}
 async function download(){setTask('download');setError('');setNotice('');try{setProgress(undefined);const key=await downloadBackup(setProgress);setNotice(t(key));}catch(e){setError(apiError(e));}finally{setTask('');}}
 async function restore(file:File){setConfirmFile(null);setTask('restore');setError('');setNotice('');try{const data=await api<{historyOver?:{id:string}[]}>('/api/backup',{method:'POST',headers:{'Content-Type':'application/zip'},body:file});onNotify(data.historyOver?.length?t('backup.toast.restoredHistoryOver',{count:data.historyOver.length}):t('backup.toast.restored'));window.location.reload();}catch(e){setError(apiError(e));setTask('');}}
 const totals=(item:{files:number;uncompressedBytes:number})=>t(item.files===1?'maintenance.summaryOne':'maintenance.summary',{count:item.files,bytes:formatBytes(item.uncompressedBytes)});
 return <Dialog title={t('backup.dialog.title')} busy={busy} onEscape={requestClose} onOpenChange={v=>{if(!v)requestClose();}}>
  <div className="modal utility-modal utility-tabbed library-modal" data-saving={task==='save'||undefined}>
   <UtilityHeader icon={Archive} title={t('backup.dialog.title')} busy={busy} onClose={requestClose}/>
   <Tabs className="utility-tabs" label={t('backup.dialog.title')} value={tab}
    onValueChange={value=>{setTab(value);setNotice('');}} items={[
     {value:'export',label:<><Download size={16}/>{t('backup.section.export')}</>,disabled:busy,content:<>
      <section className="backup-overview">
       <div className="utility-summary">
        <span className="utility-mark"><FileArchive size={22}/></span>
        <div><strong aria-live="polite" aria-busy={!summary&&!error}>{summary?totals(summary):'—'}</strong><p>{t('backup.section.exportBlurb')}</p></div>
       </div>
       <div className="backup-schedule">
        <div className="utility-setting">
         <label htmlFor="backup-frequency"><CalendarClock size={17}/>{t('maintenance.schedule')}</label>
         <Select id="backup-frequency" label={t('maintenance.schedule')} value={plan?String(plan.days):''} placeholder="—"
          disabled={busy||!plan} onValueChange={v=>void changeSchedule(Number(v))}
          options={[{value:'0',label:t('maintenance.off')},{value:'1',label:t('maintenance.daily')},{value:'7',label:t('maintenance.weekly')}]}/>
        </div>
        <p className="utility-note">{t('maintenance.keep')}</p>
        <p className="utility-note utility-inline backup-last"><Clock3 size={15}/>{t('maintenance.last')} · {plan?.last?formatDateTime(plan.last):'—'}</p>
       </div>
      </section>
      <Collapsible summary={t('common.details')}><p>{t('backup.details.format')}</p></Collapsible>
     </>},
     {value:'restore',label:<><ArchiveRestore size={16}/>{t('backup.section.restore')}</>,disabled:busy,content:<>
      <section>
       {!preview&&<p className="utility-inline"><Info size={16}/>{t('backup.restore.emptyOnly')}</p>}
       <FilePicker inputRef={fileRef} file={selected} accept=".zip,application/zip" hint=".zip"
        chooseLabel={t('backup.restore.pickFile')} disabled={busy} onChange={file=>{setPreview(undefined);setSelected(file);setError('');}}/>
      </section>
      {preview&&<section><strong className="utility-inline"><FileArchive size={18}/>{totals(preview)}</strong>
       {!preview.empty&&<p role="alert" className="storage-block utility-inline"><TriangleAlert size={16}/>{t('backup.restore.emptyOnly')}</p>}
       <Collapsible summary={t('common.details')}><ul className="storage-list archive-paths">{preview.paths.map(p=><li key={p}>{p}</li>)}</ul></Collapsible>
      </section>}
     </>},
   ]}/>
   <footer className="utility-footer">
    {error&&<span className="utility-feedback storage-block" role="alert"><TriangleAlert size={16}/>{error}</span>}
    {notice&&<span className="utility-feedback" role="status"><CircleCheck size={16}/>{notice}</span>}
    {busy&&task!=='save'&&<progress aria-label={t('backup.dialog.title')} max={100} value={task==='download'?progress:undefined}/>}
    {tab==='export'
     ? <Button variant="primary" disabled={busy} onClick={()=>void download()}><Download size={16}/>{task==='download'?t('backup.downloading'):t('backup.download')}</Button>
     : <Button variant="primary" disabled={busy||!selected||preview?.empty===false} onClick={()=>preview?setConfirmFile(selected):selected&&void inspect(selected)}>{preview?<ArchiveRestore size={16}/>:<Eye size={16}/>}{t(preview?'backup.section.restore':'storage.history.preview')}</Button>}
   </footer>
  {confirmFile&&<ConfirmDialog title={t('backup.confirm.restore.title')} confirmLabel={t('backup.section.restore')} danger onCancel={()=>setConfirmFile(null)} onConfirm={()=>void restore(confirmFile)}><p>{t('backup.confirm.restore.body',{name:confirmFile.name})}</p></ConfirmDialog>}
 </div></Dialog>;
}
