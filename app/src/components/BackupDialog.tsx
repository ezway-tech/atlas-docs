'use client';
import {useEffect,useRef,useState} from 'react';
import {Archive} from 'lucide-react';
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
 const {t}=useLocale();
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
  setTask('save');setError('');
  try{setPlan(await api('/api/backup/schedule',{method:'POST',body:JSON.stringify({days})}));}
  catch(e){setError(apiError(e));setPlan(await api<{days:number;last:number}>('/api/backup/schedule').catch(()=>undefined));}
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
 const totals=(item:{files:number;uncompressedBytes:number})=>t('maintenance.summary',{count:item.files,bytes:formatBytes(item.uncompressedBytes)});
 return <Dialog title={t('backup.dialog.title')} busy={busy} onEscape={requestClose} onOpenChange={v=>{if(!v)requestClose();}}>
  <div className="modal utility-modal utility-tabbed library-modal">
   <UtilityHeader icon={Archive} title={t('backup.dialog.title')} busy={busy} onClose={requestClose}/>
   {error&&<p className="storage-block" role="alert">{error}</p>}
   {notice&&<p role="status">{notice}</p>}
   <Tabs className="utility-tabs" label={t('backup.dialog.title')} value={tab}
    onValueChange={value=>{setTab(value);setNotice('');}} items={[
     {value:'export',label:t('backup.section.export'),disabled:busy,content:<>
      <section><p>{t('backup.section.exportBlurb')}</p></section>
      {summary&&<strong>{totals(summary)}</strong>}
      <section><p>{t('maintenance.schedule')}</p><Select label={t('maintenance.schedule')} value={String(plan?.days||0)} disabled={busy||!plan} onValueChange={v=>void changeSchedule(Number(v))} options={[{value:'0',label:t('maintenance.off')},{value:'1',label:t('maintenance.daily')},{value:'7',label:t('maintenance.weekly')}]}/>
      <p className="storage-meta">{t('maintenance.keep')}</p>
      {!!plan?.last&&<p>{t('maintenance.last')} {new Date(plan.last).toLocaleString()}</p>}</section>
      <Collapsible summary={t('common.details')}><p>{t('backup.details.format')}</p></Collapsible>
     </>},
     {value:'restore',label:t('backup.section.restore'),disabled:busy,content:<>
      <section>
       {!preview&&<p className="storage-warn">{t('backup.restore.emptyOnly')}</p>}
       <FilePicker inputRef={fileRef} file={selected} accept=".zip,application/zip" hint=".zip"
        chooseLabel={t('backup.restore.pickFile')} disabled={busy} onChange={file=>{setPreview(undefined);setSelected(file);setError('');}}/>
      </section>
      {preview&&<section><strong>{totals(preview)}</strong>
       {!preview.empty&&<p role="alert" className="storage-block">{t('backup.restore.emptyOnly')}</p>}
       <Collapsible summary={t('common.details')}><ul className="storage-list">{preview.paths.map(p=><li key={p}>{p}</li>)}</ul></Collapsible>
      </section>}
     </>},
   ]}/>
   <footer className="utility-footer">
    {busy&&<progress aria-label={t('backup.dialog.title')} max={100} value={task==='download'?progress:undefined}/>}
    {tab==='export'
     ? <Button variant="primary" disabled={busy} onClick={()=>void download()}>{task==='download'?t('backup.downloading'):t('backup.download')}</Button>
     : <Button variant="primary" disabled={busy||!selected||preview?.empty===false} onClick={()=>preview?setConfirmFile(selected):selected&&void inspect(selected)}>{t(preview?'backup.section.restore':'storage.history.preview')}</Button>}
   </footer>
  {confirmFile&&<ConfirmDialog title={t('backup.confirm.restore.title')} confirmLabel={t('backup.section.restore')} danger onCancel={()=>setConfirmFile(null)} onConfirm={()=>void restore(confirmFile)}><p>{t('backup.confirm.restore.body',{name:confirmFile.name})}</p></ConfirmDialog>}
 </div></Dialog>;
}
