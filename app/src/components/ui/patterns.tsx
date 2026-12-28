'use client';
import React,{useState,useRef} from 'react';
import {DropdownMenu as Menu,Collapsible as Collapse,Tabs as RTabs,ToggleGroup as RToggle,Toast as RToast} from 'radix-ui';
import {ChevronDown,ChevronRight} from 'lucide-react';
import {cx} from './controls';
import {useT} from '../LocaleProvider';
export function DropdownMenu({trigger,children,open,onOpenChange,align='center'}:{trigger:React.ReactElement;children:React.ReactNode;open?:boolean;onOpenChange?:(v:boolean)=>void;align?:'start'|'center'|'end'}){return <Menu.Root open={open} onOpenChange={onOpenChange}><Menu.Trigger asChild>{trigger}</Menu.Trigger><Menu.Portal><Menu.Content className="ui-menu" data-ui-popup="" sideOffset={5} collisionPadding={12} align={align}>{children}</Menu.Content></Menu.Portal></Menu.Root>;}
export function MenuItem({children,onSelect,disabled=false}:{children:React.ReactNode;onSelect?:()=>void;disabled?:boolean}){return <Menu.Item className="ui-menu-item" disabled={disabled} onSelect={onSelect}>{children}</Menu.Item>;}
export function MenuSeparator(){return <Menu.Separator className="ui-menu-separator"/>;}
export function MenuSub({trigger,children}:{trigger:React.ReactNode;children:React.ReactNode}){return <Menu.Sub><Menu.SubTrigger className="ui-menu-item ui-menu-sub-trigger">{trigger}<ChevronRight size={14}/></Menu.SubTrigger><Menu.Portal><Menu.SubContent className="ui-menu" data-ui-popup="" sideOffset={4} collisionPadding={12}>{children}</Menu.SubContent></Menu.Portal></Menu.Sub>;}
export function MenuLink({href,children}:{href:string;children:React.ReactNode}){return <Menu.Item asChild className="ui-menu-item"><a href={href} target="_blank" rel="noopener noreferrer">{children}</a></Menu.Item>;}
// A controlled menu at a pointer position also supports the tree's ellipsis button.
export function ContextMenu({x,y,children,onClose,label}:{x:number;y:number;children:React.ReactNode;onClose:()=>void;label:string}){const previous=useRef<HTMLElement|null>(typeof document==='undefined'?null:document.activeElement as HTMLElement);return <Menu.Root open onOpenChange={v=>{if(!v)onClose();}}><Menu.Trigger style={{position:'fixed',left:x,top:y,width:1,height:1,opacity:0,pointerEvents:'none'}} aria-label={label}/><Menu.Portal><Menu.Content className="ui-menu" data-ui-popup="" align="start" collisionPadding={10} sticky="always" onCloseAutoFocus={e=>{e.preventDefault();if(previous.current?.isConnected&&!document.querySelector('[data-ui-dialog]'))previous.current.focus();}}>{children}</Menu.Content></Menu.Portal></Menu.Root>;}
export function Collapsible({summary,children,defaultOpen=false,open,onOpenChange,className,actions}:{
  summary:React.ReactNode;
  children:React.ReactNode;
  defaultOpen?:boolean;
  open?:boolean;
  onOpenChange?:(open:boolean)=>void;
  className?:string;
  actions?:React.ReactNode;
}){
  const trigger=<Collapse.Trigger className="ui-collapse-trigger"><ChevronDown size={15}/>{summary}</Collapse.Trigger>;
  return <Collapse.Root open={open} onOpenChange={onOpenChange} defaultOpen={defaultOpen} className={className}>
    {actions?<div className="ui-collapse-header">{trigger}{actions}</div>:trigger}
    <Collapse.Content>{children}</Collapse.Content>
  </Collapse.Root>;
}
export function Tabs({value,onValueChange,items,label,className,actions,onReorder}:{value:string;onValueChange:(v:string)=>void;items:{value:string;label:React.ReactNode;disabled?:boolean;content:React.ReactNode}[];label:string;className?:string;actions?:React.ReactNode;onReorder?:(from:string,to:string)=>void}){const t=useT();return <RTabs.Root value={value} onValueChange={onValueChange} className={className}><div className="ui-tabs-header"><RTabs.List className="ui-tabs" aria-label={label}>{items.map(i=><RTabs.Trigger key={i.value} value={i.value} disabled={i.disabled} draggable={!!onReorder} onDragStart={onReorder?e=>{e.dataTransfer.setData('text/plain',i.value);e.dataTransfer.effectAllowed='move';}:undefined} onDragOver={onReorder?e=>{e.preventDefault();e.dataTransfer.dropEffect='move';}:undefined} onDrop={onReorder?e=>{e.preventDefault();const from=e.dataTransfer.getData('text/plain');if(from&&from!==i.value)onReorder(from,i.value);}:undefined}>{i.label}</RTabs.Trigger>)}</RTabs.List>{actions}</div>{items.map(i=><RTabs.Content key={i.value} value={i.value}>{i.content}</RTabs.Content>)}</RTabs.Root>;}
export function ToggleGroup({value,onValueChange,items,label,className,iconOnly=false}:{value:string;onValueChange:(v:string)=>void;items:{value:string;label:React.ReactNode;disabled?:boolean;name?:string}[];label:string;className?:string;iconOnly?:boolean}){return <RToggle.Root type="single" value={value} onValueChange={v=>{if(v)onValueChange(v);}} aria-label={label} className={cx('ui-toggle-group',iconOnly&&'ui-toggle-icons',className)}>{items.map(i=><RToggle.Item key={i.value} value={i.value} disabled={i.disabled} aria-label={i.name}>{i.label}</RToggle.Item>)}</RToggle.Root>;}
export function Toast({message,onClose}:{message:string;onClose:()=>void}){const t=useT();const [open,setOpen]=useState(true);return <RToast.Provider duration={4000}><RToast.Root open={open} onOpenChange={v=>{setOpen(v);if(!v)onClose();}} className="ui-toast"><RToast.Description>{message}</RToast.Description><RToast.Close aria-label={t('common.closeToast')}>×</RToast.Close></RToast.Root><RToast.Viewport className="ui-toast-viewport"/></RToast.Provider>;}
