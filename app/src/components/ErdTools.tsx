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
  const [preview,setPreview]=useState<{sql?:string;error?:string;warnings:string[]}|null>(null);
  useEffect(()=>{
    const abort=new AbortController();
    setPreview(null);
    diagramRequest(diagram.dbml,'dbml',db,false,abort.signal).then(setPreview).catch(e=>{
      if(!abort.signal.aborted)setPreview({error:e.message,warnings:[]});
    });
    return ()=>abort.abort();
  },[db,diagram.dbml]);
  return <ErdDialog title={t('erd.export')} close={close}>
    <Select value={db} options={formats} label={t('erd.dialect')} onValueChange={d=>setDb(d as Dialect)}/>
    <small>{t('erd.review')}</small>
    {!!(layout.logical.length)&&<small>{t('erd.logical')}</small>}
    {db==='snowflake'&&<small>{t('erd.snowflake')}</small>}
    {!preview?<p role="status">{t('docKind.sql.loading')}</p>:preview.error?<p role="alert">{preview.error}</p>:<>
      {!!preview.warnings.length&&<small>{t('erd.warning')} {preview.warnings.join(', ')}</small>}
      <Textarea className="erd-script" aria-label="SQL" rows={13} readOnly value={preview.sql||''}/>
      <div className="utility-footer">
        <Button onClick={()=>void navigator.clipboard.writeText(preview.sql||'')}><Copy size={15}/>SQL</Button>
        <Button variant="primary" disabled={!preview.sql} onClick={()=>downloadText('schema-'+db+'.sql',preview.sql!)}><Download size={15}/>{t('erd.export')}</Button>
      </div>
    </>}
  </ErdDialog>;
}

