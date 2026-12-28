'use client';
import {extractHeadings,headingEdit} from '@/lib/headings';
import React,{useEffect,useRef} from 'react';
import dynamic from 'next/dynamic';
import type {OnMount} from '@monaco-editor/react';
import type {editor as MonacoEditor} from 'monaco-editor';
import type {SourceCursor} from './SourceNavigation';
import {ALL_PALETTES} from '@/lib/ui-appearance-tokens';
import {useUiAppearance} from '@/lib/ui-theme';
import {useLocale} from './LocaleProvider';
import {previewScrollAdapters} from '@/lib/preview-pan.mjs';

let monacoThemesRegistered=false;
function registerMonacoThemes(monaco:typeof import('monaco-editor')){
  if(monacoThemesRegistered)return;
  monacoThemesRegistered=true;
  for(const p of ALL_PALETTES){
    monaco.editor.defineTheme(p.id,{
      base:p.kind==='dark'?'vs-dark':'vs',
      inherit:true,
      rules:[],
      colors:{
        'editor.background':p.tokens.surface,
        'editor.foreground':p.tokens.ink,
        'editorLineNumber.foreground':p.tokens.muted,
        'editorLineNumber.activeForeground':p.tokens.ink,
        'editor.lineHighlightBackground':p.tokens.soft,
        'editorCursor.foreground':p.tokens.accent,
        'editor.selectionBackground':p.tokens.accentSoft,
        'editorWidget.background':p.tokens.surface,
        'editorWidget.border':p.tokens.line,
      },
    });
  }
}

function registerDbml(monaco:typeof import('monaco-editor')){
  if(monaco.languages.getLanguages().some(({id})=>id==='dbml'))return;
  monaco.languages.register({id:'dbml'});
  monaco.languages.setLanguageConfiguration('dbml',{comments:{lineComment:'//',blockComment:['/*','*/']},brackets:[['{','}'],['[',']'],['(',')']]});
  monaco.languages.setMonarchTokensProvider('dbml',{
    ignoreCase:true,
    keywords:['Table','TableGroup','TablePartial','Ref','Project','Enum','Note','indexes','checks'],
    attributes:['pk','primary','key','not','null','unique','default','increment','delete','update','cascade','restrict','set','action','name','type','color','headercolor'],
    tokenizer:{
      root:[
        [/\/\/.*$/,'comment'],[/\/\*/,'comment','@comment'],
        [/"(?:[^"\\]|\\.)*"/,'string'],[/'(?:[^'\\]|\\.)*'/,'string'],[/\x60[^\x60]*\x60/,'string'],
        [/\d+(?:\.\d+)?/,'number'],[/[{}()[\]]/,'@brackets'],[/[<>:.,=~-]/,'delimiter'],
        [/[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*/,{cases:{'@keywords':'keyword','@attributes':'attribute.name','@default':'identifier'}}],
      ],
      comment:[[/\*\//,'comment','@pop'],[/./,'comment']],
    }
  });
}

const Monaco=dynamic(async()=>{
  const module=await import('@monaco-editor/react');
  module.loader.config({paths:{vs:'/atlas-viewers/monaco/vs'}});
  return module.default;
},{ssr:false});

export type Format='paragraph'|'h1'|'h2'|'h3'|'h4'|'h5'|'h6'|'bold'|'italic'|'link'|'list'|'number'|'task'|'quote'|'code'|'table'|'mermaid'|'divider';
export type SourceLang='markdown'|'yaml'|'sql'|'dbml'|'json'|'html';
export type FormatSamples={text:string;listItem:string;task:string;col1:string;col2:string};
const DEFAULT_SAMPLES:FormatSamples={text:'Text',listItem:'Item 1',task:'To do',col1:'Column 1',col2:'Column 2'};
export function formatting(kind:Format,text='',samples:FormatSamples=DEFAULT_SAMPLES){const body=text||samples.text;switch(kind){case'paragraph':return body;case'h1':return '# '+body;case'h4':return '#### '+body;case'h5':return '##### '+body;case'h6':return '###### '+body;case'h2':return '## '+body;case'h3':return '### '+body;case'bold':return `**${body}**`;case'italic':return `*${body}*`;case'link':return `[${body}](https://example.com)`;case'list':return '- '+(text||samples.listItem);case'number':return '1. '+(text||samples.listItem);case'task':return '- [ ] '+(text||samples.task);case'quote':return '> '+body;case'code':return '\n```bash\n'+(text||'echo hello')+'\n```\n';case'table':return `\n| ${samples.col1} | ${samples.col2} |\n| --- | --- |\n| A | B |\n`;case'mermaid':return '\n```mermaid\nflowchart LR\n A --> B\n```\n';case'divider':return '\n---\n';}}
export type EditorRef={insert:(value:string)=>void;format:(value:Format)=>void;jumpToLine:(line:number)=>void;revealLine:(line:number,column?:number)=>void;find:()=>void};
export type SourceSelection={x:number;y:number;line:number;endLine:number;text:string};
export type ImagePaste=(file:File,insert:(markdown:string)=>void)=>void;

function clipboardImage(data:DataTransfer|null){
  if(!data)return null;
  const file=[...data.files].find(item=>item.type.startsWith('image/'));
  if(file)return file;
  return [...data.items].find(item=>item.kind==='file'&&item.type.startsWith('image/'))?.getAsFile()??null;
}

const langMap:Record<SourceLang,string>={markdown:'markdown',yaml:'yaml',sql:'sql',dbml:'dbml',json:'json',html:'html'};

export function monacoLanguage(fence:string):string|null{
  const key=fence.trim().toLowerCase();
  if(!key||key==='text'||key==='plain'||key==='plaintext')return null;
  const aliases:Record<string,string>={
    yml:'yaml',yaml:'yaml',json:'json',sql:'sql',md:'markdown',markdown:'markdown',
    js:'javascript',javascript:'javascript',ts:'typescript',typescript:'typescript',
    bash:'shell',sh:'shell',shell:'shell',zsh:'shell',
    py:'python',python:'python',html:'html',css:'css',xml:'xml',
    graphql:'graphql',gql:'graphql',dockerfile:'dockerfile'
  };
  return aliases[key]??(/^[a-z0-9_+#-]+$/i.test(key)?key:null);
}

function replaceSelection(ed:MonacoEditor.IStandaloneCodeEditor,text:string){
  const model=ed.getModel();
  if(!model)return;
  const sel=ed.getSelection()??model.getFullModelRange();
  const start=model.getOffsetAt({lineNumber:sel.startLineNumber,column:sel.startColumn});
  ed.executeEdits('atlas',[ {range:sel,text,forceMoveMarkers:true} ]);
  ed.setPosition(model.getPositionAt(start+text.length));
  ed.focus();
}

export function embedHeight(source:string,max=360,min=120,line=18){
  const lines=Math.max(1,source.replace(/\n$/,'').split('\n').length);
  return Math.min(max,Math.max(min,lines*line+24))+'px';
}

export default function SourceEditor({value,onChange,apiRef,dark,lang='markdown',language,readOnly=false,height='68vh',onImagePaste,onHeadingChange,wordWrap,onReady,onCursor,onSourceMenu}:{onSourceMenu?:(selection:SourceSelection)=>void;onCursor?:(cursor:SourceCursor)=>void;onReady?:(ed:MonacoEditor.IStandaloneCodeEditor)=>void;wordWrap?:boolean;value:string;onChange:(v:string)=>void;apiRef:React.MutableRefObject<EditorRef|null>;dark:boolean;lang?:SourceLang;language?:string;readOnly?:boolean;height?:string;onImagePaste?:ImagePaste;onHeadingChange?:(level:number)=>void}){
  const {t}=useLocale();
  const {paletteId,isDark:uiIsDark,scale}=useUiAppearance();
  const monacoTheme=dark===uiIsDark?paletteId:(dark?'atlas-navy':'atlas-light');
  const fontSize=Math.round(14*scale);
  const samplesRef=useRef<FormatSamples>(DEFAULT_SAMPLES);
  samplesRef.current={text:t('editor.insertSample.text'),listItem:t('editor.insertSample.listItem'),task:t('editor.insertSample.task'),col1:t('editor.insertSample.col1'),col2:t('editor.insertSample.col2')};
  const headingChangeRef=useRef(onHeadingChange);headingChangeRef.current=onHeadingChange;
  const editor=useRef<MonacoEditor.IStandaloneCodeEditor|null>(null);
  const dbmlMark=useRef<MonacoEditor.IEditorDecorationsCollection|null>(null);
  const cursorRef=useRef(onCursor);
  cursorRef.current=onCursor;
  const menuRef=useRef(onSourceMenu);
  menuRef.current=onSourceMenu;
  const pasteRef=useRef(onImagePaste);
  const valueRef=useRef(value);
  const onChangeRef=useRef(onChange);
  const readOnlyRef=useRef(readOnly);
  pasteRef.current=onImagePaste;
  valueRef.current=value;
  onChangeRef.current=onChange;
  readOnlyRef.current=readOnly;
  const monacoLang=language||langMap[lang];
  const wrap=wordWrap??(monacoLang==='markdown');
  const dbmlScrollbarSize=Math.max(10, Math.round(10*scale));

  useEffect(()=>{
    apiRef.current={
      jumpToLine:line=>{const ed=editor.current;if(!ed)return;ed.setPosition({lineNumber:line,column:1});ed.revealLineInCenter(line);ed.focus();},
      find:()=>{
        editor.current?.focus();
        void editor.current?.getAction('actions.find')?.run();
      },
      revealLine:(line,column=1)=>{
        const ed=editor.current;
        const position=ed?.getModel()?.validatePosition({lineNumber:line,column});
        if(!ed||!position)return;
        ed.setPosition(position,'atlas-erd');
        ed.revealLineInCenter(position.lineNumber);
        dbmlMark.current?.set([{
          range:{startLineNumber:position.lineNumber,endLineNumber:position.lineNumber,startColumn:1,endColumn:1},
          options:{isWholeLine:true,className:'sync-line'}
        }]);
      },
      insert:text=>{
        if(readOnlyRef.current)return;
        const ed=editor.current;
        if(!ed){onChangeRef.current(valueRef.current+text);return;}
        replaceSelection(ed,text);
      },
      format:name=>{
        if(readOnlyRef.current)return;
        const ed=editor.current;
        const samples=samplesRef.current;
        if(!ed){onChangeRef.current(valueRef.current+'\n'+formatting(name,'',samples));return;}
        const model=ed.getModel();
        const sel=ed.getSelection();
        if(model&&sel&&(name==='paragraph'||/^h[1-6]$/.test(name))){
          const end=sel.endColumn===1&&sel.endLineNumber>sel.startLineNumber?sel.endLineNumber-1:sel.endLineNumber;
          const change=headingEdit(model.getValue(),sel.startLineNumber,end,name==='paragraph'?0:Number(name[1]));
          const range={startLineNumber:change.first,startColumn:1,endLineNumber:change.last,endColumn:model.getLineMaxColumn(change.last)};
          if(model.getValueInRange(range)===change.text){ed.focus();return;}
          ed.pushUndoStop();ed.executeEdits('atlas-heading',[{range,text:change.text,forceMoveMarkers:true}]);ed.pushUndoStop();
          const inserted=change.text.split('\n');ed.setPosition({lineNumber:change.first+inserted.length-1,column:inserted[inserted.length-1].length+1});ed.focus();return;
        }
        const picked=model&&sel?model.getValueInRange(sel):'';
        replaceSelection(ed,formatting(name,picked,samples));
      }
    };
  },[apiRef]);

  const onMount:OnMount=(ed)=>{
    editor.current=ed;
    onReady?.(ed);
    if(monacoLang==='dbml'){
      const mark=ed.createDecorationsCollection();
      dbmlMark.current=mark;
      const cursor=ed.onDidChangeCursorSelection(e=>{
        // Monaco Find sets its current match through the editor API.
        if(e.source==='atlas-erd'||(e.reason!==3&&e.source!=='api'))return;
        mark.clear();
        cursorRef.current?.({line:e.selection.positionLineNumber,source:ed.getValue()});
      });
      const menu=ed.onContextMenu(event=>{
        const open=menuRef.current;
        const model=ed.getModel();
        const pointer=event.target.position;
        const selection=ed.getSelection();
        if(!open||!model||!selection)return;
        const useRange=!selection.isEmpty()&&(!pointer||selection.containsPosition(pointer));
        const line=useRange?selection.startLineNumber:pointer?.lineNumber||selection.positionLineNumber;
        event.event.preventDefault();
        open({x:event.event.browserEvent.clientX,y:event.event.browserEvent.clientY,line,
          endLine:useRange?selection.endLineNumber:line,text:useRange?model.getValueInRange(selection):''});
      });
      ed.onDidDispose(()=>{cursor.dispose();menu.dispose();});
    }
    const node=ed.getDomNode();
    if(node&&readOnly){
      previewScrollAdapters.set(node,(dx,dy)=>{
        const left=ed.getScrollLeft(),top=ed.getScrollTop();
        ed.setScrollPosition({scrollLeft:left+dx,scrollTop:top+dy});
        return [dx-(ed.getScrollLeft()-left),dy-(ed.getScrollTop()-top)];
      });
      ed.onDidDispose(()=>{previewScrollAdapters.delete(node);});
    }
    if(monacoLang==='markdown'&&headingChangeRef.current){
      let headings=extractHeadings(ed.getValue());
      const updateHeading=()=>{const line=ed.getPosition()?.lineNumber||1;headingChangeRef.current?.(headings.find(h=>h.line<=line&&h.endLine>=line)?.level||0);};
      const cursor=ed.onDidChangeCursorPosition(updateHeading),content=ed.onDidChangeModelContent(()=>{headings=extractHeadings(ed.getValue());updateHeading();});updateHeading();
      ed.onDidDispose(()=>{cursor.dispose();content.dispose();});
    }
    if(monacoLang!=='markdown'||readOnly)return;
    if(!node)return;
    const onPaste=(event:ClipboardEvent)=>{
      const file=clipboardImage(event.clipboardData),cb=pasteRef.current;
      if(!file||!cb)return;
      event.preventDefault();
      event.stopPropagation();
      const at=ed.getPosition();
      cb(file,text=>{
        const model=ed.getModel();
        if(!model||!at){onChangeRef.current(valueRef.current+text);return;}
        const range={startLineNumber:at.lineNumber,startColumn:at.column,endLineNumber:at.lineNumber,endColumn:at.column};
        const start=model.getOffsetAt(at);
        ed.executeEdits('atlas',[ {range,text,forceMoveMarkers:true} ]);
        ed.setPosition(model.getPositionAt(start+text.length));
        ed.focus();
      });
    };
    node.addEventListener('paste',onPaste,true);
    ed.onDidDispose(()=>node.removeEventListener('paste',onPaste,true));
  };

  useEffect(()=>{
    editor.current?.updateOptions({fontSize});
  },[fontSize]);

  return <Monaco
    loading={readOnly?<pre style={{width:'100%',height:'100%',overflow:'hidden',background:'var(--surface)',color:'var(--ink)'}}>{value.slice(0,4000)}</pre>:t('common.loading')}
    value={value}
    language={monacoLang}
    theme={monacoTheme}
    height={height}
    beforeMount={monaco=>{registerMonacoThemes(monaco);registerDbml(monaco)}}
    onChange={readOnly?undefined:v=>onChange(v??'')}
    onMount={onMount}
    options={{
      readOnly,
      contextmenu:!onSourceMenu,
      automaticLayout:true,
      fontSize,
      fontFamily:'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
      minimap:{enabled:false},
      scrollBeyondLastLine:false,
      scrollbar:monacoLang==='dbml'?{
        verticalScrollbarSize:dbmlScrollbarSize,
        horizontalScrollbarSize:dbmlScrollbarSize,
      }:undefined,
      wordWrap:wrap?'on':'off',
      lineNumbers:'on',
      folding:true,
      renderLineHighlight:readOnly?'none':'line',
      padding:{top:12,bottom:12},
      tabSize:2,
      stickyScroll:{enabled:false},
      domReadOnly:readOnly,
      overviewRulerLanes:0
    }}
  />;
}
