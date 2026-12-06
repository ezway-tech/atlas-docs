'use client';
import {useState,type ReactNode} from 'react';
import {Expand,X} from 'lucide-react';
import {useLocale} from './LocaleProvider';
import {IconButton} from './ui/controls';
import {Dialog} from './ui/dialog';
import {Tooltip} from './Tooltip';
import {PreviewZoomControls,type PreviewZoomHandle} from './PreviewZoom';

export function PreviewHeader({title,center,actions,zoom,onExpand,onClose,expandLabel}:{title:string;center?:ReactNode;actions?:ReactNode;zoom?:PreviewZoomHandle;onExpand?:()=>void;onClose?:()=>void;expandLabel?:string}){
  const {t}=useLocale();
  const label=expandLabel||t('reader.expandPreview');
  return <span className="preview-header">
    <span className="preview-header-label">{title}</span>
    {center&&<span className="preview-header-center">{center}</span>}
    <span className="preview-header-actions">
      {actions}
      {zoom&&<PreviewZoomControls {...zoom}/>}
      {onExpand&&<Tooltip content={label}><IconButton label={label} aria-haspopup="dialog" className="preview-icon-btn" onClick={onExpand}><Expand size={17}/></IconButton></Tooltip>}
      {onClose&&<Tooltip content={t('common.close')}><IconButton label={t('common.close')} className="preview-icon-btn" onClick={onClose}><X size={20}/></IconButton></Tooltip>}
    </span>
  </span>;
}

export default function ExpandablePreview({children,title,center,actions,zoom,pauseInline=false}:{children:(expanded:boolean)=>ReactNode;title:string;center?:ReactNode;actions?:ReactNode;zoom?:PreviewZoomHandle;pauseInline?:boolean}){
  const [expanded,setExpanded]=useState(false);
  return <div className="expandable-preview">
    <PreviewHeader title={title} center={center} actions={actions} zoom={zoom} onExpand={()=>setExpanded(true)}/>
    {(!pauseInline||!expanded)&&children(false)}
    {expanded&&<Dialog title={title} closeOnOutside onOpenChange={setExpanded}>
      <div className="modal expanded-preview" data-ui-block-shortcuts="">
        <PreviewHeader title={title} center={center} actions={actions} zoom={zoom} onClose={()=>setExpanded(false)}/>
        <div className="expanded-preview-content markdown-body">{children(true)}</div>
      </div>
    </Dialog>}
  </div>;
}
