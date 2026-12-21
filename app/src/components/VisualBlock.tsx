'use client';
import {Node} from '@tiptap/core';
import {NodeViewWrapper,ReactNodeViewRenderer,type NodeViewProps} from '@tiptap/react';
import {Pencil} from 'lucide-react';
import {createContext,useCallback,useContext,useRef,useState} from 'react';
import Markdown from './Markdown';
import {SourceNavigation} from './SourceNavigation';
import {useLocale} from './LocaleProvider';
import {Button,Textarea} from './ui/controls';
import {Dialog} from './ui/dialog';

export const VisualContext=createContext({docId:'',dark:false});

function Block({node,updateAttributes}:NodeViewProps){
  const {docId,dark}=useContext(VisualContext);
  const {t}=useLocale();
  const raw:string=node.attrs.raw;
  const [draft,setDraft]=useState<string|null>(null);
  const input=useRef<HTMLTextAreaElement>(null);
  const title=t('editor.block.edit');
  const save=useCallback(async(body:string)=>{
    updateAttributes({raw:raw.includes('\r\n')?body.replace(/\r?\n/g,'\r\n'):body});
  },[raw,updateAttributes]);
  return <NodeViewWrapper className="visual-block" contentEditable={false}>
    <div className="visual-block-heading">
      <Button size="sm" variant="ghost" onClick={()=>setDraft(raw)}><Pencil size={14}/>{title}</Button>
    </div>
    <SourceNavigation.Provider value={null}>
      {/^(?:\s*<|\s*\[[^\]]+\]:)/.test(raw)
        ?<pre>{raw}</pre>
        :<Markdown docId={docId} content={raw} dark={dark} saveTable={save}/>}
    </SourceNavigation.Provider>
    {draft!==null&&<Dialog title={title} initialFocus={input} onOpenChange={open=>{if(!open)setDraft(null);}}>
      <div className="modal visual-block-dialog" data-ui-block-shortcuts="">
        <div className="modal-heading"><h2>{title}</h2></div>
        <Textarea ref={input} aria-label={t('editor.label.markdownSource')} spellCheck={false} value={draft} onChange={e=>setDraft(e.target.value)}/>
        <div className="modal-actions">
          <Button variant="ghost" onClick={()=>setDraft(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!draft.trim()} onClick={()=>{if(draft!==raw)save(draft);setDraft(null);}}>{t('common.apply')}</Button>
        </div>
      </div>
    </Dialog>}
  </NodeViewWrapper>;
}

export const VisualBlock=Node.create({
  name:'atlasBlock',group:'block',atom:true,isolating:true,
  addAttributes:()=>({raw:{default:'',rendered:false}}),
  renderHTML:({node})=>['pre',{},node.attrs.raw],
  renderText:({node})=>node.attrs.raw,
  renderMarkdown:node=>node.attrs?.raw??'',
  addNodeView:()=>ReactNodeViewRenderer(Block),
});
