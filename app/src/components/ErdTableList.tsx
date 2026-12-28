'use client';
import {useMemo,useState} from 'react';
import {Eye,EyeOff,Search,Table2} from 'lucide-react';
import type {Table,View} from '@/lib/erd';
import {useT} from './LocaleProvider';
import {Button,Collapsible,Ellipsis,IconButton,Input,Tooltip} from './ui';

export default function ErdTableList({tables,groups,hidden,selected,focus,visibility}:{
  tables:Table[];
  groups:View['groups'];
  hidden:Set<string>;
  selected:string[];
  focus:(name:string)=>void;
  visibility:(names:string[],visible:boolean)=>void;
}){
  const t=useT();
  const [query,setQuery]=useState('');
  const {schemas,byGroup}=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    const schemas=new Map<string,string[]>();
    const members=new Set(groups.filter(group=>group.name.toLowerCase().includes(needle)).flatMap(group=>group.members));
    const matches=new Set<string>();
    for(const {name} of tables){
      const schema=name.includes('.')?name.slice(0,name.lastIndexOf('.')):'public';
      if(needle&&!name.toLowerCase().includes(needle)&&!schema.toLowerCase().includes(needle)&&!members.has(name))continue;
      matches.add(name);
      if(!schemas.has(schema))schemas.set(schema,[]);
      schemas.get(schema)!.push(name);
    }
    const byGroup=groups.map(group=>({
      name:group.name,names:group.members.filter(name=>matches.has(name))
    })).filter(group=>group.names.length);
    return {schemas,byGroup};
  },[tables,groups,query]);
  const toggle=(name:string,names:string[])=>{
    const visible=names.every(item=>!hidden.has(item));
    const label=t(visible?'erd.hideItem':'erd.showItem',{name});
    return <Tooltip content={label}><IconButton className="erd-visibility" size="sm" label={label} onClick={()=>visibility(names,!visible)}>
      {visible?<Eye size={15}/>:<EyeOff size={15}/>}
    </IconButton></Tooltip>;
  };
  const bucket=(title:string,names:string[])=>
    <Collapsible key={title} className="erd-bucket" defaultOpen actions={toggle(title,names)}
      summary={<span className="erd-group-label">
        <Ellipsis text={title}/>
        <small>{names.filter(name=>!hidden.has(name)).length}/{names.length}</small>
      </span>}>
      {names.map(name=>{
        const active=selected.includes(name);
        return <div className="erd-table-row" key={name} data-selected={active} data-hidden={hidden.has(name)}>
          <Button className="erd-table-name" size="sm" aria-pressed={active} onClick={()=>focus(name)}>
            <Table2 size={14} aria-hidden/><Ellipsis text={name}/>
          </Button>
          {toggle(name,[name])}
        </div>;
      })}
    </Collapsible>;
  return <aside className="erd-table-list nowheel nodrag nopan" aria-label={t('erd.tables')}>
    <div className="erd-list-head"><strong>{t('erd.tables')}</strong></div>
    <div className="erd-list-filters">
      <div className="erd-list-search">
        <Search size={15} aria-hidden/>
        <Input value={query} onChange={event=>setQuery(event.target.value)} aria-label={t('erd.tableFilter')}
          placeholder={t('erd.tableFilter')}/>
      </div>
    </div>
    <div className="erd-table-scroll">
      {schemas.size>0&&<section aria-label={t('erd.schemas')}>
        <strong>{t('erd.schemas')}</strong>
        {[...schemas].map(([name,names])=>bucket(name,names))}
      </section>}
      {byGroup.length>0&&<section aria-label={t('erd.groups')}>
        <strong>{t('erd.groups')}</strong>
        {byGroup.map(({name,names})=>bucket(name,names))}
      </section>}
      {!schemas.size&&<small className="erd-table-empty" role="status">{t('erd.none')}</small>}
    </div>
    {hidden.size>0&&<Button className="erd-show-tables" variant="ghost" size="sm" onClick={()=>visibility([...hidden],true)}>{t('erd.showAll')}</Button>}
  </aside>;
}

