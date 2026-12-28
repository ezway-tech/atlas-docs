'use client';
import {useContext,useRef,useState} from 'react';
import {GitFork} from 'lucide-react';
import {designFile,defaultLayout,type Dialect} from '@/lib/erd';
import {useT} from './LocaleProvider';
import ExpandablePreview from './ExpandablePreview';
import SourceEditor,{type EditorRef} from './SourceEditor';
import {ErdWorkspace,diagramRequest} from './ErdWorkspace';
import {ErdDialog} from './ErdEditors';
import {formats} from './ErdTools';
import {Button,Field,Input,Select} from './ui';

export default function SqlSourcePreview({source,dark,compact,docId}:{
  source:string;
  dark:boolean;
  compact?:boolean;
  docId?:string;
}){
  const t=useT();
  const workspace=useContext(ErdWorkspace);
  const editor=useRef<EditorRef|null>(null);
  const [open,setOpen]=useState(false);
  const [title,setTitle]=useState('');
  const [dialect,setDialect]=useState<Dialect|'auto'>('auto');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const current=workspace?.current;
  const isCurrent=!compact&&current?.kind==='sql'&&docId===current.id;
  const targetId=docId?.replace(/\.sql$/i,'.dbml');
  const hasMatchingDbml=isCurrent&&workspace?.docs.some(doc=>doc.kind==='dbml'&&doc.id===targetId);
  const canCreate=isCurrent&&!hasMatchingDbml&&!!workspace?.create;
  async function create(){
    if(!title.trim()||busy||!workspace?.create)return;
    setBusy(true);
    setError('');
    try{
      const result=await diagramRequest(source,dialect);
      if(result.error||!result.dbml||!result.tables.length)throw Error(result.error||t('docKind.sql.noTables'));
      const layout=defaultLayout();
      if(dialect!=='auto')layout.dialect=dialect;
      if(current)layout.sources=[{name:current.title,start:1,doc:current.id}];
      layout.origins=Object.fromEntries([
        ...result.tables.filter(table=>table.line).map(table=>[table.name,table.line!]),
        ...result.refs.filter(ref=>ref.line).map(ref=>[
          ref.from+'.'+ref.fromColumns.join(', ')+' → '+ref.to+'.'+ref.toColumns.join(', '),ref.line!
        ]),
      ]);
      await workspace.create(title.trim(),designFile(result.dbml,layout));
      setOpen(false);
    }catch(e){
      setError((e as Error).message);
    }finally{
      setBusy(false);
    }
  }
  const action=canCreate?<Button size="sm" onClick={()=>{setTitle((current?.title||'schema')+' ERD');setError('');setOpen(true)}}><GitFork size={14}/>{t('erd.design')}</Button>:null;
  return <>
    <ExpandablePreview title="SQL" pauseInline actions={action}>
      {expanded=><div className="artifact-content sql-source-content">
        <SourceEditor value={source} lang="sql" dark={dark} readOnly apiRef={editor}
          height={expanded?'100%':'min(50vh, 440px)'} onChange={()=>{}}/>
      </div>}
    </ExpandablePreview>
    {open&&<ErdDialog title={t('erd.design')} busy={busy} close={()=>setOpen(false)}>
      <form onSubmit={event=>{event.preventDefault();void create()}}>
        <Field label={t('erd.name')}><Input autoFocus required value={title} onChange={e=>setTitle(e.target.value)}/></Field>
        <Select label={t('erd.dialect')} value={dialect} disabled={busy}
          options={[{value:'auto',label:t('erd.auto')},...formats]} onValueChange={value=>setDialect(value as Dialect|'auto')}/>
        <p>{t('erd.saveHint')}</p>
        {error&&<p role="alert">{error}</p>}
        <div className="utility-footer">
          <Button disabled={busy} onClick={()=>setOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" disabled={busy||!title.trim()}>{t('common.save')}</Button>
        </div>
      </form>
    </ErdDialog>}
  </>;
}

