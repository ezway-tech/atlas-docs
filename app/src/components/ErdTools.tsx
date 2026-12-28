'use client';
import {useEffect,useState} from 'react';
import {Copy,Download} from 'lucide-react';
import {dialects,type Diagram,type Dialect,type AtlasLayout} from '@/lib/erd';
import {useT} from './LocaleProvider';
import {Button,Select,Textarea} from './ui';
import {ErdDialog} from './ErdEditors';
import {diagramRequest,downloadText} from './ErdWorkspace';

export const formats=dialects.map((value,i)=>({value,label:['PostgreSQL','MySQL','SQL Server','Oracle','SQLite','Snowflake'][i]}));
export function ExportSql({diagram,layout,close}:{diagram:Diagram;layout:AtlasLayout;close:()=>void}){
  const t=useT();
  const [db,setDb]=useState<Dialect>(layout.dialect||'postgres');
  const [preview,setPreview]=useState<{db:Dialect;source:string;sql?:string;error?:string;warnings:string[]}>();
  const [copying,setCopying]=useState(false);
  const [notice,setNotice]=useState('');
  const source=diagram.dbml;
  const pending=preview?.db!==db||preview.source!==source;
  const sql=pending||preview.error?'':preview.sql||'';
  useEffect(()=>{
    const abort=new AbortController();
    diagramRequest(source,'dbml',db,false,abort.signal).then(result=>{
      if(!abort.signal.aborted)setPreview({db,source,sql:result.sql,error:result.error,warnings:result.warnings});
    }).catch(e=>{
      if(!abort.signal.aborted)setPreview({db,source,error:e.message,warnings:[]});
    });
    return ()=>abort.abort();
  },[db,source]);
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>setNotice(''),3000);
    return ()=>clearTimeout(timer);
  },[notice]);
  async function copy(){
    if(!sql||copying)return;
    setCopying(true);
    try{
      await navigator.clipboard.writeText(sql);
      setNotice(t('common.copied'));
    }catch{
      setNotice(t('erd.copySqlFailed'));
    }finally{
      setCopying(false);
    }
  }
  return <ErdDialog title={t('erd.export')} close={close}>
    <Select value={db} options={formats} label={t('erd.dialect')} onValueChange={d=>{setNotice('');setDb(d as Dialect)}}/>
    <small>{t('erd.review')}</small>
    {!!layout.logical.length&&<small>{t('erd.logical')}</small>}
    <div className="erd-export-preview" aria-busy={pending}>
      {db==='snowflake'&&<small>{t('erd.snowflake')}</small>}
      {!pending&&!!preview.warnings.length&&<small>{t('erd.warning')} {preview.warnings.join(', ')}</small>}
      {!pending&&preview.error?<p role="alert">{preview.error}</p>:
        <Textarea className="erd-script" aria-label="SQL" readOnly inert={pending} value={preview?.sql||''}/>}
      {notice&&<small className="erd-copy-notice" role="status">{notice}</small>}
      {pending&&<span role="status" className="erd-export-loading" data-delayed={!!preview?.sql}>{t('docKind.sql.loading')}</span>}
    </div>
    <div className="utility-footer">
      <Button variant="secondary" disabled={!sql||copying} onClick={copy}>
        <Copy size={15}/>{t('erd.copySql')}
      </Button>
      <Button variant="primary" disabled={!sql} onClick={()=>downloadText('schema-'+db+'.sql',sql)}>
        <Download size={15}/>{t('erd.export')}
      </Button>
    </div>
  </ErdDialog>;
}
