'use client';
import React,{createContext,useContext,useRef} from 'react';
import {Dialog as RDialog} from 'radix-ui';
import {Button,cx} from './controls';
import {useT} from '../LocaleProvider';
const Depth=createContext(0);
export type DialogProps={open?:boolean;onOpenChange:(open:boolean)=>void;title:string;children:React.ReactElement;overlayClassName?:string;busy?:boolean;closeOnOutside?:boolean;onEscape?:()=>void;priority?:number;initialFocus?:React.RefObject<HTMLElement|null>};
export function Dialog({open=true,onOpenChange,title,children,overlayClassName,busy=false,closeOnOutside=false,onEscape,priority,initialFocus}:DialogProps){
 const depth=useContext(Depth);const previous=useRef<HTMLElement|null>(typeof document!=='undefined'?document.activeElement as HTMLElement:null);
 const focusOnOpen=(e:Event)=>{
  if(document.activeElement instanceof HTMLElement&&document.activeElement!==document.body)previous.current=document.activeElement;
  if(initialFocus?.current){e.preventDefault();initialFocus.current.focus();}
 };
 return <Depth.Provider value={depth+1}><RDialog.Root open={open} onOpenChange={v=>{if(!busy)onOpenChange(v);}}><RDialog.Portal><RDialog.Overlay className={cx('backdrop ui-dialog-overlay',overlayClassName)} style={{zIndex:priority??200+depth*20}}><RDialog.Content asChild aria-describedby={undefined} onOpenAutoFocus={focusOnOpen} onEscapeKeyDown={e=>{e.stopPropagation();if(busy||onEscape){e.preventDefault();if(!busy)onEscape?.();}}} onPointerDownOutside={e=>{if(busy||!closeOnOutside)e.preventDefault();}} onCloseAutoFocus={e=>{e.preventDefault();if(previous.current?.isConnected)previous.current.focus();}}>{React.cloneElement(children as React.ReactElement<React.HTMLAttributes<HTMLElement>>,{'data-ui-dialog':''} as React.HTMLAttributes<HTMLElement>,<RDialog.Title className="ui-sr-only">{title}</RDialog.Title>,(children.props as {children:React.ReactNode}).children)}</RDialog.Content></RDialog.Overlay></RDialog.Portal></RDialog.Root></Depth.Provider>;
}
export function Sheet(props:DialogProps){return <Dialog {...props} overlayClassName={cx('ui-sheet-overlay',props.overlayClassName)}/>;}
export function ConfirmDialog({title,children,onCancel,onConfirm,confirmLabel,cancelLabel,danger=false,busy=false}:{title:string;children:React.ReactNode;onCancel:()=>void;onConfirm:()=>void;confirmLabel?:string;cancelLabel?:string;danger?:boolean;busy?:boolean}){const t=useT();const ok=confirmLabel??t('common.confirm');const cancel=cancelLabel??t('common.cancel');return <Dialog title={title} onOpenChange={v=>{if(!v)onCancel();}} busy={busy} priority={600}><div className="modal ui-confirm" data-ui-block-shortcuts=""><div className="modal-heading"><h2>{title}</h2></div><div>{children}</div><div className="modal-actions"><Button variant="ghost" autoFocus disabled={busy} onClick={onCancel}>{cancel}</Button><Button variant={danger?'danger':'primary'} disabled={busy} onClick={onConfirm}>{ok}</Button></div></div></Dialog>;}
