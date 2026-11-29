'use client';
import {useState,type ReactNode} from 'react';
import {Expand,X} from 'lucide-react';
import {useLocale} from './LocaleProvider';
import {Button} from './ui/controls';
import {Dialog} from './ui/dialog';
import {Tooltip} from './Tooltip';

export function PreviewHeader({title,actions,onExpand,expandLabel}:{title:string;actions?:ReactNode;onExpand?:()=>void;expandLabel?:string}){
  const {t}=useLocale();
  const label=expandLabel||t('reader.expandPreview');
  return <span className="preview-header">
    <span className="preview-header-label">{title}</span>
    <span className="preview-header-actions">
      {actions}
      {onExpand&&<Tooltip content={label}><Button aria-label={label} aria-haspopup="dialog" onClick={onExpand}><Expand size={17}/></Button></Tooltip>}
    </span>
  </span>;
}

export default function ExpandablePreview({children,title,actions,pauseInline=false}:{children:(expanded:boolean)=>ReactNode;title:string;actions?:ReactNode;pauseInline?:boolean}){
  const {t}=useLocale();
  const [expanded,setExpanded]=useState(false);
  return <div className="expandable-preview">
    <PreviewHeader title={title} actions={actions} onExpand={()=>setExpanded(true)}/>
    {(!pauseInline||!expanded)&&children(false)}
    {expanded&&<Dialog title={title} closeOnOutside onOpenChange={setExpanded}>
      <div className="modal expanded-preview" data-ui-block-shortcuts="">
        <PreviewHeader title={title} actions={<>{actions}<Button aria-label={t('common.close')} onClick={()=>setExpanded(false)}><X size={20}/></Button></>}/>
        <div className="expanded-preview-content markdown-body">{children(true)}</div>
      </div>
    </Dialog>}
  </div>;
}
