'use client';
import {Button as UiButton} from './ui/controls';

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
import ExpandablePreview,{PreviewHeader} from './ExpandablePreview';
import ZoomLayer,{type ZoomMode} from './ZoomLayer';
import {PreviewZoomStage,usePreviewZoom,type PreviewZoomHandle} from './PreviewZoom';
import SourceEditor,{embedHeight,monacoLanguage,type EditorRef} from './SourceEditor';
import OpenApiView from './OpenApiView';
import SqlView from './SqlView';
import {useLocale} from './LocaleProvider';
import {useUiAppearance} from '@/lib/ui-theme';
import {peekAtlasSession} from '@/lib/atlas-client';
import {withMediaSession} from '@/lib/media-url';

type Cell=React.ReactElement<{children?:React.ReactNode;rowSpan?:number;colSpan?:number}>;
function elements(children:React.ReactNode){return React.Children.toArray(children).filter(React.isValidElement) as Cell[];}
function ReadingTable({children}:{children:React.ReactNode}){
 const {t}=useLocale(),[mode,setMode]=useState('grid'),[pinned,setPinned]=useState(false);
 const zoom=usePreviewZoom();
 const sections=elements(children);
 const rows=(tag:string)=>sections.filter(s=>s.type===tag).flatMap(s=>elements(s.props.children).map(row=>elements(row.props.children)));
 const heads=rows('thead'),columns=heads[0]??[],body=rows('tbody');
 const simple=heads.length===1&&columns.length>0&&body.every(row=>row.length===columns.length)&&[columns,...body].every(row=>row.every(c=>!(Number(c.props.colSpan)>1||Number(c.props.rowSpan)>1)));
 const actions=<>{simple&&<select aria-label={t('view.mode')} value={mode} onChange={e=>setMode(e.target.value)}>{['grid','record','transpose'].map(v=><option key={v} value={v}>{t('view.'+v)}</option>)}</select>}
 {mode==='grid'&&<UiButton aria-pressed={pinned} onClick={()=>setPinned(v=>!v)}>{t('view.pin')}</UiButton>}</>;
 return <ExpandablePreview title={t('editor.format.table')} actions={actions} zoom={zoom.handle}>{()=><PreviewZoomStage mode="content" fluidContent scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale}>{mode==='record'&&simple?<div className="record-list">{body.map((row,i)=><dl key={i}>{row.map((cell,j)=><React.Fragment key={j}><dt>{columns[j].props.children}</dt><dd>{cell.props.children}</dd></React.Fragment>)}</dl>)}</div>:<div className={'markdown-table-scroll reading-table'+(pinned?' pin-first':'')} tabIndex={0}>
 {mode==='transpose'&&simple?<table><tbody>{columns.map((col,j)=><tr key={j}><th scope="row">{col.props.children}</th>{body.map((row,i)=><td key={i}>{row[j].props.children}</td>)}</tr>)}</tbody></table>:<table>{children}</table>}</div>}</PreviewZoomStage>}</ExpandablePreview>;
}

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

function Diagram({code,onZoom,dark}:{code:string;onZoom:(svg:string,mode:ZoomMode)=>void;dark:boolean}){
  const {t}=useLocale();
  const {paletteId}=useUiAppearance();
  const ref=useRef<HTMLDivElement>(null),[error,setError]=useState('');
  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      try{
        setError('');
        if(ref.current)ref.current.innerHTML='';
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
  const [fit,setFit]=useState(false);
  const zoom=usePreviewZoom();
  const open=(mode:ZoomMode)=>{const html=ref.current?.innerHTML||'';if(html.includes('<svg'))onZoom(html,mode);};
  return <div className="preview-card"><PreviewHeader title="Mermaid" actions={<UiButton aria-pressed={fit} onClick={()=>setFit(v=>!v)}>{t('view.fit')}</UiButton>} zoom={zoom.handle} expandLabel={t('reader.zoomDiagramFullscreen')} onExpand={error?undefined:()=>open('fullscreen')}/><div className="diagram">{error?<pre>{error}</pre>:<PreviewZoomStage mode="content" scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale} viewportClassName={fit&&zoom.scale===1?'diagram-scroll fit-diagram':'diagram-scroll'}><UiButton type="button" className="diagram-open" aria-label={t('reader.zoomDiagram')} onClick={()=>open('medium')}><div ref={ref}/></UiButton></PreviewZoomStage>}</div></div>;
}

function FenceMonaco({value,language,dark,expanded,wrap}:{wrap:boolean;value:string;language:string;dark:boolean;expanded:boolean}){
  const apiRef=useRef<EditorRef|null>(null);
  const {scale}=useUiAppearance();
  return <div className="md-monaco"><SourceEditor value={value} onChange={()=>{}} apiRef={apiRef} wordWrap={wrap} dark={dark} language={language} readOnly height={expanded?"calc(90dvh - 105px)":embedHeight(value,360,120,Math.round(18*scale))}/></div>;
}

function SqlBlock({value,dark}:{value:string;dark:boolean}){
  const [sqlZoom,setSqlZoom]=useState<PreviewZoomHandle|null>(null);
  return <ExpandablePreview title="SQL" zoom={sqlZoom??undefined}>{expanded=><div className="md-embed md-sql"><SqlView source={value} dark={dark} diagramOnly={!expanded} compact={!expanded} onZoomChange={setSqlZoom}/></div>}</ExpandablePreview>;
}

function OpenApiBlock({value,dark}:{value:string;dark:boolean}){
  const zoom=usePreviewZoom();
  return <ExpandablePreview title="OpenAPI" zoom={zoom.handle}>{()=><PreviewZoomStage mode="content" fluidContent scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale}><div className="md-embed md-openapi"><OpenApiView source={value} dark={dark}/></div></PreviewZoomStage>}</ExpandablePreview>;
}

function MarkdownImage({mediaSrc,altText,alt,zoomLabel,expandLabel,onOpen}:{mediaSrc:string;altText:string;alt?:string;zoomLabel:string;expandLabel:string;onOpen:(mode:ZoomMode)=>void}){
  const zoom=usePreviewZoom();
  return <span className="preview-card image-preview"><PreviewHeader title={altText} zoom={zoom.handle} expandLabel={expandLabel} onExpand={()=>onOpen('fullscreen')}/><PreviewZoomStage mode="content" scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale}><UiButton type="button" className="zoom-hit" aria-label={alt?zoomLabel:expandLabel} onClick={()=>onOpen('medium')}><img className="md-image" src={mediaSrc} alt={altText}/></UiButton></PreviewZoomStage></span>;
}

function Code({children,language,onZoom,dark}:{children:React.ReactNode;language:string;onZoom:(svg:string,mode:ZoomMode)=>void;dark:boolean}){
  const {t}=useLocale();
  const [wrap,setWrap]=useState(false);
  const [copied,setCopied]=useState(false),value=String(children||'').replace(/\n$/,'');
  const zoom=usePreviewZoom();
  const lang=language.trim().toLowerCase();
  if(lang==='d2')return <D2Diagram source={value}/>;
  if(lang==='mermaid')return <Diagram code={value} onZoom={onZoom} dark={dark}/>;
  if(lang==='sql')return <SqlBlock value={value} dark={dark}/>;
  if((lang==='yaml'||lang==='yml')&&looksLikeOpenApi(value))return <OpenApiBlock value={value} dark={dark}/>;
  const monacoLang=monacoLanguage(lang);
  const copyTip=copied?t('common.copied'):t('common.copy');
  const copyButton=<Tooltip content={copyTip}><UiButton type="button" className="preview-icon-btn" aria-label={t('common.copy')} onClick={async()=>{await navigator.clipboard.writeText(value);setCopied(true);setTimeout(()=>setCopied(false),1100);}}>{copied?<Check size={14}/>:<Copy size={14}/>}</UiButton></Tooltip>;
  return <ExpandablePreview title={language.toUpperCase()||'TEXT'} zoom={zoom.handle} actions={<><UiButton aria-pressed={wrap} onClick={()=>setWrap(v=>!v)}>{t('view.wrap')}</UiButton>{copyButton}</>}>{expanded=><PreviewZoomStage mode="content" fluidContent scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale}><div className={'code-block'+(monacoLang?' md-code-monaco':'')}>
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

const SPEC_EXT=/\.(md|ya?ml|sql|json)$/i;

function folderLink(id:string,href:string,image=false){
  const session=peekAtlasSession();
  if(!session?.folderMode||!href||/^(?:[a-z]+:|[/#?])/i.test(href))return null;
  const parts=id.split('/').slice(0,-1);
  const [pathname,fragment]=href.split('#');
  if(!image&&!viewerFor(pathname)&&!/\.(?:md|markdown|ya?ml|sql|json)$/i.test(pathname))return null;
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

export default function Markdown({content,docId,comments=[],activeId,onComment,findBlock,dark=false}:{content:string;docId:string;comments?:Comment[];activeId?:string|null;onComment?:(id:string)=>void;findBlock?:string;dark?:boolean}){
  const {t}=useLocale();
  const [zoom,setZoom]=useState<{image?:{src:string;alt:string};svg?:string;mode:ZoomMode}|null>(null);
  const articleRef=useRef<HTMLElement>(null),openerIndex=useRef(-1);
  const openZoom=(value:NonNullable<typeof zoom>)=>{
    openerIndex.current=Array.from(articleRef.current?.querySelectorAll('button')||[]).indexOf(document.activeElement as HTMLButtonElement);
    setZoom(value);
  };
  const closeZoom=()=>{
    setZoom(null);
    requestAnimationFrame(()=>articleRef.current?.querySelectorAll('button')[openerIndex.current]?.focus());
  };
  const annotate=(tag:'p'|'h1'|'h2'|'h3'|'li'|'blockquote',children:React.ReactNode,rest:Record<string,unknown>)=>{const text=plain(children),id=blockId(text);const found=comments.filter(c=>c.blockId===id||(!!c.quote&&text.includes(c.quote))),active=found.some(c=>c.id===activeId);const result=highlight(children,found,onComment||(()=>{}),t('reader.commentGoTo'));const pins=onComment&&found.length>0?<span className="comment-pins">{found.map((c,i)=><Tooltip key={c.id} content={t('reader.commentPin',{n:i+1})}><UiButton type="button" onClick={()=>onComment(c.id)} aria-label={t('reader.commentPin',{n:i+1})} className={c.id===activeId?'focused':''}><MessageCircle size={13}/>{i+1}</UiButton></Tooltip>)}</span>:null;const props={...rest,'data-block':id,className:`md-block ${found.length?'has-comment':''} ${active?'active-comment':''} ${id===findBlock?'find-current':''}`};switch(tag){case'p':return <p {...props}>{result}{pins}</p>;case'h1':return <h1 {...props}>{result}{pins}</h1>;case'h2':return <h2 {...props}>{result}{pins}</h2>;case'h3':return <h3 {...props}>{result}{pins}</h3>;case'li':return <li {...props}>{result}{pins}</li>;default:return <blockquote {...props}>{result}{pins}</blockquote>;}};
  const components={
    p:({children,...rest}:any)=>annotate('p',children,rest),
    h1:({children,...rest}:any)=>annotate('h1',children,rest),
    h2:({children,...rest}:any)=>annotate('h2',children,rest),
    h3:({children,...rest}:any)=>annotate('h3',children,rest),
    li:({children,...rest}:any)=>annotate('li',children,rest),
    blockquote:({children,...rest}:any)=>annotate('blockquote',children,rest),
    table:({children}:any)=><ReadingTable>{children}</ReadingTable>,
    pre:({children}:any)=>{
      const code=children as React.ReactElement<{children:React.ReactNode;className?:string}>;
      if(React.isValidElement(code)){
        const lang=code.props.className?.replace('language-',''),source=String(code.props.children||'').trimEnd();
        if(lang==='artifact'){
          try{
            const spec=JSON.parse(source);
            if(typeof spec.name==='string'&&typeof spec.src==='string'&&viewerFor(spec.name)){
              const src=/^\/api\/media\/[0-9a-f-]{36}$/i.test(spec.src)?withMediaSession(spec.src,peekAtlasSession()||{}):
                /^\/api\/docs\/project\/(?:[\w~.% -]+\/)*[\w~.% -]+$/.test(spec.src)?spec.src+'?bytes=1':projectFile('/api/docs/'+docId,spec.src);
              const preview=<ArtifactViewer name={spec.name} src={src} dark={dark}/>;
              return spec.collapsed===true?<Collapsible className="artifact-collapsible" summary={spec.name}>{preview}</Collapsible>:preview;
            }
          }catch{/* Keep incomplete embed definitions readable while editing. */}
        }
        if(lang&&['vega','vega-lite','html','svg','dot','bpmn','geojson','csv','tsv','excalidraw'].includes(lang))return <ArtifactViewer name={'preview.'+lang} source={source} dark={dark}/>;
      }
      return React.isValidElement(code)?<Code language={code.props.className?.replace('language-','')||'text'} onZoom={(svg,mode)=>openZoom({svg,mode})} dark={dark}>{code.props.children}</Code>:<ExpandablePreview title="TEXT">{()=><div className="code-block"><pre>{children}</pre></div>}</ExpandablePreview>;
    },
    a:({href,children}:any)=>{
      const docs=folderLink(docId,String(href||''))||resolveDocHref(docId,String(href||''));
      if(docs)return <Link href={docs}>{children}</Link>;
      const session=peekAtlasSession();
      const url=withMediaSession(String(href||''),session||{});
      return <a href={url} target={url.startsWith('http')?'_blank':undefined} rel="noreferrer">{children}</a>;
    },
    img:({src,alt}:any)=>{const session=peekAtlasSession();const mediaSrc=folderLink(docId,String(src||''),true)||withMediaSession(String(src||''),session||{});const altText=String(alt||t('reader.imageAltDefault'));return <MarkdownImage mediaSrc={mediaSrc} altText={altText} alt={alt} zoomLabel={alt?t('reader.zoomImageNamed',{alt:String(alt)}):t('reader.zoomImage')} expandLabel={t('reader.zoomFullscreen')} onOpen={mode=>openZoom({mode,image:{src:mediaSrc,alt:altText}})}/>;},
    code:({children,className,...rest}:any)=><code className={className} {...rest}>{children}</code>
  };
  const wiki=markdownWiki(content);
  return <><article ref={articleRef} className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSlug]} components={components}>{wiki}</ReactMarkdown></article>{zoom&&<ZoomLayer initialMode={zoom.mode} image={zoom.image} svg={zoom.svg} onClose={closeZoom}/>}</>;
}
