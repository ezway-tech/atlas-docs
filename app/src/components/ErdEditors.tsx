'use client';
import type {ReactNode} from 'react';
import {Database} from 'lucide-react';
import {useT} from './LocaleProvider';
import {Dialog,UtilityHeader} from './ui';

export function ErdDialog({title,close,children,busy=false,compact=false}:{title:string;close:()=>void;children:ReactNode;busy?:boolean;compact?:boolean}){
  return <Dialog title={title} busy={busy} onOpenChange={v=>{if(!v)close()}}>
    <div className={'modal utility-modal erd-dialog'+(compact?' utility-compact':'')}>
      <UtilityHeader icon={Database} title={title} onClose={close} busy={busy}/>
      {children}
    </div>
  </Dialog>;
}
