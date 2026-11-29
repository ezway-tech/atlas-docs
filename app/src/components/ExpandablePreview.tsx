'use client';
import {useState,type ReactNode} from 'react';
import {Expand,X} from 'lucide-react';
import {useLocale} from './LocaleProvider';
import {Button} from './ui/controls';
import {Dialog} from './ui/dialog';
import {Tooltip} from './Tooltip';

export default function ExpandablePreview({children,pauseInline=false}:{children:(expanded:boolean)=>ReactNode;pauseInline?:boolean}){
  const {t}=useLocale();
  const [expanded,setExpanded]=useState(false);
  const label=t('reader.expandPreview');
  return <div className="expandable-preview">
    <Tooltip content={label}><Button className="preview-fullscreen" aria-label={label} aria-haspopup="dialog" onClick={()=>setExpanded(true)}><Expand size={18}/></Button></Tooltip>
    {(!pauseInline||!expanded)&&children(false)}
    {expanded&&<Dialog title={label} closeOnOutside onOpenChange={setExpanded}>
      <div className="modal expanded-preview" data-ui-block-shortcuts="">
        <div className="modal-heading"><h2>{label}</h2><Button aria-label={t('common.close')} onClick={()=>setExpanded(false)}><X size={20}/></Button></div>
        <div className="expanded-preview-content markdown-body">{children(true)}</div>
      </div>
    </Dialog>}
  </div>;
}
