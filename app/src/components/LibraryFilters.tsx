'use client';
import {useState,type ReactNode} from 'react';
import {SlidersHorizontal,X} from 'lucide-react';
import {useLocale} from './LocaleProvider';
import {Button,Popover} from './ui/controls';

export function LibraryFilters({label,count,onClear,onOpen,onDone,canClear=!!count,children}:{
 label:string;count:number;onClear:()=>void;children:ReactNode;
 onOpen?:()=>void;onDone?:()=>void;canClear?:boolean;
}){
 const {t}=useLocale();
 const [open,setOpen]=useState(false);
 return (
  <Popover label={label} open={open} onOpenChange={next=>{
   if(next) onOpen?.();
   setOpen(next);
  }} trigger={
   <Button className="btn ghost resource-filter-trigger" data-active={count>0}>
    <SlidersHorizontal size={17}/>{t('resources.filter.title')}
    {count>0&&<span className="resource-filter-count">{count}</span>}
   </Button>
  }>
   <div className="resource-filter-panel">
    <div className="resource-filter-heading">
     <strong>{t('resources.filter.title')}</strong>
     <Button aria-label={t('resources.filter.close')} onClick={()=>setOpen(false)}><X size={18}/></Button>
    </div>
    {children}
    <div className="resource-filter-footer">
     <Button variant="ghost" disabled={!canClear} onClick={onClear}>{t('resources.filter.clear')}</Button>
     <Button variant="primary" onClick={()=>{onDone?.();setOpen(false)}}>{t('common.done')}</Button>
    </div>
   </div>
  </Popover>
 );
}
