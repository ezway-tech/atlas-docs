'use client';
import {SecretButton} from './SecretManager';
import {secretReferences} from '@/lib/secret-references';
import {Button as UiButton} from './ui/controls';
import {mermaidLine} from '@/lib/source-targets';
import {FenceNavigation,useSourceAction} from './SourceNavigation';
import {ViewDocument,BlockView,useViewState} from './ViewMemory';
import {indexPreviews,type Inventory} from '@/lib/preview-views';
import TableChart from './TableChart';
import {readData} from '@/lib/table-chart';
import SmartTable, { TableDraftScope, type TablePosition } from './SmartTable';
import {scanTables} from '../lib/smart-codec.mjs';
import {validTable,type TableData} from '../lib/expandable-table';
import ReadingTable from './ReadingTable';

import {Collapsible} from './ui/patterns';
import D2Diagram from './D2Diagram';
import ArtifactViewer from './artifacts/ArtifactViewer';
import {viewerFor} from '@/lib/viewer-registry';
import {projectFile} from './artifacts/load-preview';
import React,{useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';import remarkGfm from 'remark-gfm';import rehypeSlug from 'rehype-slug';
import {MessageCircle,Copy,Check} from 'lucide-react';
import {markdownWiki} from '@/lib/headings';
import type {Comment} from '@/lib/types';
import {looksLikeOpenApi} from '@/lib/spec';
import {Tooltip} from './Tooltip';
import ExpandablePreview,{PreviewCard} from './ExpandablePreview';
import ZoomLayer,{type ZoomMode} from './ZoomLayer';
import {PreviewZoomStage,usePreviewZoom} from './PreviewZoom';
import SourceEditor,{embedHeight,monacoLanguage,type EditorRef} from './SourceEditor';
import StructuredPreview from './StructuredPreview';

import {useLocale} from './LocaleProvider';
import {useUiAppearance} from '@/lib/ui-theme';
import {peekAtlasSession} from '@/lib/atlas-client';
import {withMediaSession} from '@/lib/media-url';

function hash(t:string){let n=2166136261;for(const c of t){n=Math.imul(n^c.charCodeAt(0),16777619);}return (n>>>0).toString(36);}
export function plain(node:React.ReactNode):string{if(typeof node==='string'||typeof node==='number')return String(node);if(Array.isArray(node))return node.map(plain).join('');if(React.isValidElement<{children?:React.ReactNode}>(node))return plain(node.props.children);return '';}
export function blockId(value:string){return 'block-'+hash(value.slice(0,1000));}

function cssVar(name:string,fallback:string){
  const value=getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value||fallback;
}

function atlasTheme(dark:boolean){
  return {
    darkMode:dark,
    background:cssVar('--bg',dark?'#0f1724':'#f7f9fd'),
    primaryColor:cssVar('--surface',dark?'#172132':'#ffffff'),
    primaryTextColor:cssVar('--ink',dark?'#eaf0fb':'#1e2c44'),
    primaryBorderColor:cssVar('--line',dark?'#293b54':'#e1e7f0'),
    secondaryColor:cssVar('--soft',dark?'#1e2d42':'#f1f4fa'),
    secondaryTextColor:cssVar('--body',dark?'#bdcade':'#455570'),
    secondaryBorderColor:cssVar('--line',dark?'#293b54':'#e1e7f0'),
    tertiaryColor:cssVar('--accentsoft',dark?'#253557':'#ebefff'),
    tertiaryTextColor:cssVar('--ink',dark?'#eaf0fb':'#1e2c44'),
    tertiaryBorderColor:cssVar('--accent',dark?'#9baeff':'#4c68e5'),
    lineColor:cssVar('--muted',dark?'#879ab5':'#8290a6'),
    textColor:cssVar('--body',dark?'#bdcade':'#455570'),
    mainBkg:cssVar('--surface',dark?'#172132':'#ffffff'),
    nodeBorder:cssVar('--line',dark?'#293b54':'#e1e7f0'),
    clusterBkg:cssVar('--soft',dark?'#1e2d42':'#f1f4fa'),
    clusterBorder:cssVar('--line',dark?'#293b54':'#e1e7f0'),
    titleColor:cssVar('--ink',dark?'#eaf0fb':'#1e2c44'),
    edgeLabelBackground:cssVar('--bg',dark?'#0f1724':'#f7f9fd'),
    fontFamily:"Inter,'Segoe UI',system-ui,sans-serif",
    fontSize:'16px'
  };
}

function Diagram({code,dark}:{code:string;dark:boolean}){
  const jump=useSourceAction(code);
  const {t}=useLocale();
  const {paletteId}=useUiAppearance();
  const ref=useRef<HTMLDivElement>(null),[error,setError]=useState('');
  const base=useRef(jump.base);
  React.useLayoutEffect(()=>{
    base.current=jump.base;
    ref.current?.querySelectorAll('g.node').forEach(node=>{
      const n=mermaidLine(code,node);
      if(n)node.setAttribute('data-source-line',String(jump.base+n));
    });
  },[jump.base,code]);
  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      try{
        setError('');
        const mermaid=(await import('mermaid')).default;
        mermaid.initialize({
          startOnLoad:false,
          securityLevel:'strict',
          theme:'base',
          themeVariables:atlasTheme(dark),
          themeCSS:'.node rect,.node polygon,.node circle,.node ellipse{rx:8px;ry:8px}',
          flowchart:{htmlLabels:false,curve:'basis'}
        });
        const result=await mermaid.render('chart-'+crypto.randomUUID().replaceAll('-',''),code);
        if(ref.current&&!cancelled){
          ref.current.innerHTML=result.svg;
          const svg=ref.current.querySelector('svg');
          svg?.querySelectorAll('g.node').forEach(node=>{
           const n=mermaidLine(code,node);
           if(n)node.setAttribute('data-source-line',String(base.current+n));
          });
          const vb=svg?.viewBox.baseVal;
          if(svg&&vb?.width&&vb?.height){
            svg.style.width=vb.width+'px';svg.style.height=vb.height+'px';svg.style.maxWidth='none';
          }
        }
      }catch(e){
        if(!cancelled)setError(String(e));
      }
    })();
    return()=>{cancelled=true;};
  },[code,dark,paletteId]);
  const [fit,setFit]=useViewState('fit',false);
  const [overlay,setOverlay]=useState<{svg:string;mode:ZoomMode}|null>(null);
  const zoom=usePreviewZoom();
  const open=(mode:ZoomMode)=>{const svg=ref.current?.innerHTML||'';if(svg.includes('<svg'))setOverlay({svg,mode});};
  return <>
    <PreviewCard title="Mermaid" sourceAction={jump.action} actions={<UiButton className="preview-action-btn" aria-pressed={fit} onClick={()=>setFit(v=>!v)}>{t('view.fit')}</UiButton>} zoom={zoom.handle} inlineResizable={!error} expandLabel={t('reader.zoomDiagramFullscreen')} onExpand={error?undefined:()=>open('fullscreen')}>
      <div className="diagram">{error?<pre>{error}</pre>:<PreviewZoomStage mode="content" scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale} viewportClassName={fit&&zoom.scale===1?'diagram-scroll fit-diagram':'diagram-scroll'}><UiButton type="button" className="diagram-open" aria-label={t('reader.zoomDiagram')} onClick={e=>{
        const selection=window.getSelection();
        if(e.detail&&selection&&!selection.isCollapsed&&e.currentTarget.contains(selection.anchorNode))return;
        const node=(e.target as Element).closest('g.node');
        const line=node&&mermaidLine(code,node);
        if(node&&line&&jump.action&&!zoom.panMode){jump.select(line,node.textContent?.trim()||'');if(jump.split)return}
        open('medium');
      }}><div ref={ref}/></UiButton></PreviewZoomStage>}</div>
    </PreviewCard>
    {overlay&&<ZoomLayer initialMode={overlay.mode} svg={overlay.svg} onClose={()=>setOverlay(null)}/>}
  </>;
}

function FenceMonaco({value,language,dark,expanded,wrap}:{wrap:boolean;value:string;language:string;dark:boolean;expanded:boolean}){
  const apiRef=useRef<EditorRef|null>(null);
  const {scale}=useUiAppearance();
  const contentHeight=embedHeight(value,Infinity,120,Math.round(18*scale));
  const height=expanded?'100cqh':`min(${contentHeight}, var(--inline-preview-height, 360px))`;
  return <div className="md-monaco" style={{height}}><SourceEditor value={value} onChange={()=>{}} apiRef={apiRef} wordWrap={wrap} dark={dark} language={language} readOnly height={height}/></div>;
}

function MarkdownImage({mediaSrc,altText,alt,zoomLabel,expandLabel}:{mediaSrc:string;altText:string;alt?:string;zoomLabel:string;expandLabel:string}){
  const zoom=usePreviewZoom();
  const [overlay,setOverlay]=useState<ZoomMode|null>(null);
  return <>
    <PreviewCard as="span" className="preview-card image-preview" title={altText} zoom={zoom.handle} inlineResizable expandLabel={expandLabel} onExpand={()=>setOverlay('fullscreen')}>
      <PreviewZoomStage mode="content" scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale}><UiButton type="button" className="zoom-hit" aria-label={alt?zoomLabel:expandLabel} onClick={()=>setOverlay('medium')}><img className="md-image" src={mediaSrc} alt={altText}/></UiButton></PreviewZoomStage>
    </PreviewCard>
    {overlay&&<ZoomLayer initialMode={overlay} image={{src:mediaSrc,alt:altText}} onClose={()=>setOverlay(null)}/>}
  </>;
}

function Code({children,language,dark}:{children:React.ReactNode;language:string;dark:boolean}){
  const {t}=useLocale();
  const [wrap,setWrap]=useViewState('wrap',false);
  const [copied,setCopied]=useState(false),value=String(children||'').replace(/\n$/,'');
  const zoom=usePreviewZoom();
  const lang=language.trim().toLowerCase();
  const [chart,setChart]=useViewState('showChart',false);
  const table=React.useMemo(()=>lang==='json'?readData('data.json',value):null,[lang,value]);
  const diagram=lang.match(/^dbml-view:(\d+)$/);
  if(diagram)return <StructuredPreview embedded kind="dbml" source={value} dark={dark} viewIndex={Number(diagram[1])}/>;
  if(lang==='d2')return <D2Diagram source={value}/>;
  if(lang==='mermaid')return <Diagram code={value} dark={dark}/>;
  if(lang==='dbml')return <StructuredPreview embedded kind={lang} source={value} dark={dark}/>;
  if((lang==='yaml'||lang==='yml'||lang==='json')&&looksLikeOpenApi(value))return <StructuredPreview embedded kind={lang==='json'?'json':'yaml'} source={value} dark={dark}/>;
  const monacoLang=monacoLanguage(lang);
  const copyTip=copied?t('common.copied'):t('common.copy');
  const copyButton=<Tooltip content={copyTip}><UiButton type="button" className="preview-icon-btn" aria-label={t('common.copy')} onClick={async()=>{await navigator.clipboard.writeText(value);setCopied(true);setTimeout(()=>setCopied(false),1100);}}>{copied?<Check size={14}/>:<Copy size={14}/>}</UiButton></Tooltip>;
  return <ExpandablePreview title={language.toUpperCase()||'TEXT'} zoom={zoom.handle} inlineResizable actions={<>{table&&<UiButton className="preview-action-btn" aria-pressed={chart} onClick={()=>setChart(!chart)}>{t('chart.title')}</UiButton>}<UiButton className="preview-action-btn" aria-pressed={wrap} onClick={()=>setWrap(v=>!v)}>{t('view.wrap')}</UiButton>{copyButton}</>}>{expanded=>chart&&table?<TableChart table={table} zoom={zoom}/>:<PreviewZoomStage mode="content" fluidContent scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale}><div className={'code-block'+(monacoLang?' md-code-monaco':'')}>
    {monacoLang?<FenceMonaco value={value} language={monacoLang} dark={dark} expanded={expanded} wrap={wrap}/>:<pre style={wrap?{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}:undefined}><code>{value}</code></pre>}
  </div></PreviewZoomStage>}</ExpandablePreview>;
}

function highlight(children:React.ReactNode,comments:Comment[],open:(id:string)=>void,goLabel:string):React.ReactNode{
  if(typeof children==='string'){
    const matches=comments.filter(c=>c.quote&&children.includes(c.quote));if(!matches.length)return children;
    let cursor=0;const result:React.ReactNode[]=[];while(cursor<children.length){const first=matches.map(c=>({c,i:children.indexOf(c.quote,cursor)})).filter(x=>x.i>=0).sort((a,b)=>a.i-b.i)[0];if(!first){result.push(children.slice(cursor));break;}result.push(children.slice(cursor,first.i));result.push(<Tooltip key={`${cursor}-${first.c.id}`} content={goLabel}><mark onClick={()=>open(first.c.id)} className="comment-mark">{first.c.quote}</mark></Tooltip>);cursor=first.i+first.c.quote.length;}return result;
  }
  if(Array.isArray(children))return children.map((x,i)=><React.Fragment key={i}>{highlight(x,comments,open,goLabel)}</React.Fragment>);
  if(React.isValidElement<{children?:React.ReactNode}>(children))return React.cloneElement(children,{},highlight(children.props.children,comments,open,goLabel));return children;
}

const SPEC_EXT=/\.(md|ya?ml|sql|dbml|json)$/i;

function folderLink(id:string,href:string,image=false){
  const session=peekAtlasSession();
  if(!session?.folderMode||!href||/^(?:[a-z]+:|[/#?])/i.test(href))return null;
  const parts=id.split('/').slice(0,-1);
  const [pathname,fragment]=href.split('#');
  if(!image&&!viewerFor(pathname)&&!/\.(?:md|markdown|ya?ml|sql|dbml|json)$/i.test(pathname))return null;
  for(const raw of pathname.split('/')){
    let name;
    try{name=decodeURIComponent(raw);}catch{return null;}
    if(name==='..'){if(parts.length<2)return null;parts.pop();}
    else if(name&&name!=='.'){
      const encoded=/^[a-zA-Z0-9_. -]+$/.test(name)?name:'~'+btoa(Array.from(new TextEncoder().encode(name),b=>String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
      parts.push(encodeURIComponent(encoded));
    }
  }
  const target=parts.join('/');
  return image?'/api/folder-image/'+target+'?'+new URLSearchParams({rt:session.runtimeId,lib:session.libraryId||''}):'/docs/'+target+(fragment?'#'+fragment:'');
}
function resolveDocHref(docId:string,href:string){
  let url=String(href||'');
  if(!SPEC_EXT.test(url))return null;
  const parts=docId.split('/');parts.pop();
  const combined=url.startsWith('/')?url.replace(/^\//,''):parts.join('/')+'/'+url;
  const pieces:string[]=[];
  for(const bit of combined.split('/')){if(bit==='..')pieces.pop();else if(bit!=='.')pieces.push(bit);}
  let id=pieces.join('/');
  if(id.endsWith('.md'))id=id.slice(0,-3);
  return '/docs/'+id;
}

type Annotations={comments:Comment[];activeId?:string|null;onComment?:(id:string)=>void;findBlock?:string};
const AnnotationContext=React.createContext<Annotations>({comments:[]});
function annotated(tag:'p'|'h1'|'h2'|'h3'|'h4'|'h5'|'h6'|'li'|'blockquote'){
  return function Annotated({children,node,...rest}:any){
    const {comments,activeId,onComment,findBlock}=React.useContext(AnnotationContext);
    const {t}=useLocale();
    const text=plain(children),id=blockId(text);
    const found=comments.filter(c=>c.blockId===id||(!!c.quote&&text.includes(c.quote))),active=found.some(c=>c.id===activeId);
    const result=highlight(children,found,onComment||(()=>{}),t('reader.commentGoTo'));
    const pins=onComment&&found.length>0?<span className="comment-pins">{found.map((c,i)=><Tooltip key={c.id} content={t('reader.commentPin',{n:i+1})}><UiButton type="button" onClick={()=>onComment(c.id)} aria-label={t('reader.commentPin',{n:i+1})} className={c.id===activeId?'focused':''}><MessageCircle size={13}/>{i+1}</UiButton></Tooltip>)}</span>:null;
    const props={...rest,'data-source-line':node?.position?.start.line,'data-source-end':node?.position?.end.line,'data-block':id,className:`md-block ${found.length?'has-comment':''} ${active?'active-comment':''} ${id===findBlock?'find-current':''}`};
    const Tag=tag;
    return <Tag {...props}>{result}{pins}</Tag>;
  };
}

// React Markdown uses component identity to reconcile each tag. Keep the types
// stable while passing document-specific render functions through context.
type RenderTag='table'|'pre'|'a'|'img'|'code';
const RenderContext=React.createContext<Record<RenderTag,(props:any)=>React.ReactNode>|null>(null);
function renderer(tag:RenderTag){
  return function Render(props:any){
    const render=React.useContext(RenderContext)!;
    return render[tag](props);
  };
}
const markdownComponents={
  p:annotated('p'),h1:annotated('h1'),h2:annotated('h2'),h3:annotated('h3'),
  h4:annotated('h4'),h5:annotated('h5'),h6:annotated('h6'),li:annotated('li'),
  blockquote:annotated('blockquote'),table:renderer('table'),pre:renderer('pre'),
  a:renderer('a'),img:renderer('img'),code:renderer('code'),
};

export default function Markdown({saveTable,content,docId,viewScope,comments=[],activeId,onComment,findBlock,dark=false }:{saveTable?:(content:string)=>Promise<void>;content:string;docId:string;viewScope?:string;comments?:Comment[];activeId?:string|null;onComment?:(id:string)=>void;findBlock?:string;dark?:boolean}){
  const {t}=useLocale();
  const annotations=React.useMemo(()=>({comments,activeId,onComment,findBlock}),[comments,activeId,onComment,findBlock]);
  // Search and comment updates must not replace embedded frames or editors.
  const resume=useRef<{id:string;content:string;line:number;position:TablePosition} | undefined>(undefined);
  const blocks=React.useMemo<Inventory>(()=>new Map(),[content,docId]);
  useEffect(()=>{
    if(resume.current?.content===content)resume.current=undefined;
  },[content]);
  const tree=React.useMemo(()=>{
    const saved=resume.current;
    const remember=(render:(props:any)=>React.ReactNode)=>function Embedded(props:any){
      const pos=props.node?.position;
      const block=<BlockView offset={pos?.start.offset}>{render(props)}</BlockView>;
      if(props.node?.tagName==='img')return block;
      return <div className="source-embed" data-source-line={pos?.start.line} data-source-end={pos?.end.line}><FenceNavigation line={pos?.start.line}>{block}</FenceNavigation></div>;
    };
    const parsed=scanTables(content).filter(b=>{try{return validTable(b.data as TableData)}catch{return false}});
    const tables=parsed.map(b=>b.data as TableData);
    function smart(line:number,children?:React.ReactNode){
      const block=parsed.find(b=>b.line===line);
      if(!block)return null;
      const elements=(nodes:React.ReactNode)=>React.Children.toArray(nodes).filter(React.isValidElement) as React.ReactElement<{children:React.ReactNode}>[];
      const rendered=elements(children).filter(s=>s.type==='tbody').flatMap(s=>elements(s.props.children).map(r=>elements(r.props.children).map(c=>c.props.children)));
      const position=saved?.id===docId&&saved.content===content&&saved.line===line?saved.position:undefined;
      const persist=async(body:string,position:TablePosition)=>{
       const previous=resume.current;
       resume.current={id:docId,content:body,line,position};
       try{await saveTable!(body)}catch(e){resume.current=previous;throw e}
      };
      return <SmartTable documentTable resume={position} sourceLine={block.kind==='table'?line:undefined} data={block.data as TableData} tables={tables} rendered={rendered} save={saveTable?async (next,position)=>{
       const after=block.replace(next);
       if(after===content)return;
       await persist(after,position);
      }:undefined}/>;
    }
    const components={
      table:remember(({children,node})=>smart(node?.position?.start.line,children)??<ReadingTable>{children}</ReadingTable>),
      pre:remember(({children,node})=>{
        const code=children as React.ReactElement<{children:React.ReactNode;className?:string}>;
        if(React.isValidElement(code)){
          const lang=code.props.className?.replace('language-',''),source=String(code.props.children||'').trimEnd();
          if(lang==='expandable-table'&&node?.position){
            const block=smart(node.position.start.line);
            if(block)return block;
          }
          if(lang==='artifact'){
            try{
              const spec=JSON.parse(source);
              if(typeof spec.name==='string'&&typeof spec.src==='string'&&viewerFor(spec.name)){
                const src=/^\/api\/media\/[0-9a-f-]{36}$/i.test(spec.src)?withMediaSession(spec.src,peekAtlasSession()||{}):
                  /^\/api\/docs\/project\/(?:[\w~.% -]+\/)*[\w~.% -]+$/.test(spec.src)?spec.src+'?bytes=1':projectFile('/api/docs/'+docId,spec.src);
                const preview=<ArtifactViewer name={spec.name} src={src} dark={dark} inlineResizable/>;
                return spec.collapsed===true?<Collapsible className="artifact-collapsible" summary={spec.name}>{preview}</Collapsible>:preview;
              }
            }catch{/* Keep incomplete embed definitions readable while editing. */}
          }
          if(lang&&['vega','vega-lite','html','svg','dot','bpmn','geojson','csv','tsv','excalidraw'].includes(lang))return <ArtifactViewer name={'preview.'+lang} source={source} dark={dark} inlineResizable/>;
        }
        return React.isValidElement(code)?<Code language={code.props.className?.replace('language-','')||'text'} dark={dark}>{code.props.children}</Code>:<ExpandablePreview title="TEXT" inlineResizable>{()=><div className="code-block"><pre>{children}</pre></div>}</ExpandablePreview>;
      }),
      a:({href,children}:any)=>{
        if(typeof href==='string'&&href.startsWith('#atlas-vault='))return <SecretButton reference={href.slice(13)}/>;
        const docs=folderLink(docId,String(href||''))||resolveDocHref(docId,String(href||''));
        if(docs)return <Link href={docs}>{children}</Link>;
        const session=peekAtlasSession();
        const url=withMediaSession(String(href||''),session||{});
        return <a href={url} target={url.startsWith('http')?'_blank':undefined} rel="noreferrer">{children}</a>;
      },
      img:remember(({src,alt})=>{const session=peekAtlasSession();const mediaSrc=folderLink(docId,String(src||''),true)||withMediaSession(String(src||''),session||{});const altText=String(alt||t('reader.imageAltDefault'));return <MarkdownImage mediaSrc={mediaSrc} altText={altText} alt={alt} zoomLabel={alt?t('reader.zoomImageNamed',{alt:String(alt)}):t('reader.zoomImage')} expandLabel={t('reader.zoomFullscreen')}/>;}),
      code:({children,className,...rest}:any)=><code className={className} {...rest}>{children}</code>
    };
    const cleaned=parsed.filter(b=>b.managed).reduceRight((raw,b)=>{
     const pos=raw.lastIndexOf('<!--atlas-table:1 ',b.end);
     return pos<b.start?raw:raw.slice(0,pos)+raw.slice(pos,b.end).replace(/[^\r\n]/g,'')+raw.slice(b.end);
    },content);
    const wiki=markdownWiki(cleaned);
    return <RenderContext.Provider value={components}><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSlug,indexPreviews(blocks),secretReferences]} components={markdownComponents}>{wiki}</ReactMarkdown></RenderContext.Provider>;
  },[blocks,content,docId,dark,t,saveTable]);
  return <article className="markdown-body"><ViewDocument scope={viewScope} doc={docId} blocks={blocks}>
    <AnnotationContext.Provider value={annotations}><TableDraftScope>{tree}</TableDraftScope></AnnotationContext.Provider>
  </ViewDocument></article>;
}
