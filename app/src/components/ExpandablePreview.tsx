'use client';
import {useViewMenu,useViewState} from './ViewMemory';
import {useRef,useState,type ReactNode} from 'react';
import {ChevronsDownUp,ChevronsUpDown,Expand,FileCode2,X} from 'lucide-react';
import {useLocale} from './LocaleProvider';
import {Button,IconButton} from './ui/controls';
import {Dialog} from './ui/dialog';
import {Tooltip} from './Tooltip';
import {PreviewZoomControls,type PreviewZoomHandle} from './PreviewZoom';

type PreviewHeaderProps={title:string;sourceAction?:{label:string;go:()=>void}|null;center?:ReactNode;actions?:ReactNode;endActions?:ReactNode;zoom?:PreviewZoomHandle;onExpand?:()=>void;onClose?:()=>void;expandLabel?:string};

function PreviewHeader({title,sourceAction,center,actions,endActions,zoom,onExpand,onClose,expandLabel,onToggleHeight,inlineExpanded}:PreviewHeaderProps&{onToggleHeight?:()=>void;inlineExpanded?:boolean}){
  const {t}=useLocale();
  const viewMenu=useViewMenu();
  const label=expandLabel||t('reader.expandPreview');
  const heightLabel=t(inlineExpanded?'reader.collapseInlinePreview':'reader.expandInlinePreview');
  const expandButton=onExpand&&<Tooltip content={label}><IconButton label={label} aria-haspopup="dialog" className="preview-icon-btn" onClick={onExpand}><Expand size={17}/></IconButton></Tooltip>;
  return <span className="preview-header">
    <span className="preview-header-label">{title}</span>
    {center&&<span className="preview-header-center">{center}</span>}
    <span className="preview-header-actions">
      {actions}
      {zoom&&<PreviewZoomControls {...zoom}/>}
      {onToggleHeight&&<Tooltip content={heightLabel}><IconButton label={heightLabel} aria-expanded={inlineExpanded} className="preview-icon-btn" onClick={onToggleHeight}>{inlineExpanded?<ChevronsDownUp size={17}/>:<ChevronsUpDown size={17}/>}</IconButton></Tooltip>}
      {viewMenu}
      {sourceAction&&<span className="preview-source-group">
        <Tooltip content={sourceAction.label}><IconButton className="preview-icon-btn source-action" label={sourceAction.label} onClick={()=>{onClose?.();sourceAction.go()}}><FileCode2 size={17}/></IconButton></Tooltip>
        {onExpand&&expandButton}
      </span>}
      {!sourceAction&&expandButton}
      {endActions}
      {onClose&&<Tooltip content={t('common.close')}><IconButton label={t('common.close')} className="preview-icon-btn" onClick={onClose}><X size={20}/></IconButton></Tooltip>}
    </span>
  </span>;
}

export function PreviewCard({as:Tag='div',className,inlineResizable=false,children,...header}:Omit<PreviewHeaderProps,'onClose'>&{as?:'div'|'span';className?:string;inlineResizable?:boolean;children:ReactNode}){
  const [inlineExpanded,setInlineExpanded]=useViewState('expanded',false);
  return <Tag className={className??'preview-card'} data-inline-expanded={inlineExpanded||undefined}>
    <PreviewHeader {...header} inlineExpanded={inlineExpanded} onToggleHeight={inlineResizable?()=>setInlineExpanded(value=>!value):undefined}/>
    {children}
  </Tag>;
}

export default function ExpandablePreview({children,title,sourceAction,center,actions,endActions,zoom,fullscreenZoom=zoom,pauseInline=false,inlineResizable=false}:{children:(expanded:boolean)=>ReactNode;title:string;sourceAction?:{label:string;go:()=>void}|null;center?:ReactNode;actions?:ReactNode;endActions?:ReactNode;zoom?:PreviewZoomHandle;fullscreenZoom?:PreviewZoomHandle|null;pauseInline?:boolean;inlineResizable?:boolean}){
  const [expanded,setExpanded]=useState(false);
  const fullscreen=useRef<HTMLDivElement>(null);
  return <>
    <PreviewCard className="expandable-preview" title={title} sourceAction={sourceAction} center={center} actions={actions} endActions={endActions} zoom={zoom} inlineResizable={inlineResizable} onExpand={()=>setExpanded(true)}>
      {(!pauseInline||!expanded)&&children(false)}
    </PreviewCard>
    {expanded&&<Dialog title={title} overlayClassName="preview-fullscreen-overlay" initialFocus={fullscreen} onOpenChange={setExpanded}>
      <div ref={fullscreen} tabIndex={-1} className="modal expanded-preview" data-ui-block-shortcuts="">
        <PreviewHeader title={title} sourceAction={sourceAction} center={center} actions={actions} endActions={endActions} zoom={fullscreenZoom??undefined} onClose={()=>setExpanded(false)}/>
        <div className="expanded-preview-content markdown-body">{children(true)}</div>
      </div>
    </Dialog>}
  </>;
}

export type PreviewMode='source'|'preview'|'split';
export function PreviewModes({mode,setMode}:{mode:PreviewMode;setMode:(mode:PreviewMode)=>void}){
  const {t}=useLocale();
  return (
    <span className="preview-mode-group" role="group" aria-label={t('editor.mode.label')}>
      {(['source', 'preview', 'split'] as const).map((m) => (
        <Button key={m} className="preview-mode-btn" aria-pressed={m === mode} onClick={() => setMode(m)}>
          {t(
            m === 'source'
              ? 'editor.mode.source'
              : m === 'split'
                ? 'editor.mode.split'
                : 'editor.mode.preview',
          )}
        </Button>
      ))}
    </span>
  );
}
