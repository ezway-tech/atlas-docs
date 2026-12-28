'use client';
import {MAX_FOLDER_DEPTH} from '../library/folder-depth.mjs';
import {Button as UiButton,Field,IconButton,Input as UiInput,Textarea as UiTextarea} from './ui/controls';

import {Dialog,Sheet,ConfirmDialog} from './ui/dialog';
import {ContextMenu,MenuItem,Toast,ToggleGroup,Tabs} from './ui/patterns';
import {Select} from './ui/select';
import React,{Suspense,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import dynamic from 'next/dynamic';import Link from 'next/link';import {usePathname,useRouter,useSearchParams} from 'next/navigation';
import {Folder,FolderPlus,FilePlus2,FileText,Pin,PinOff,Eye,EyeOff,Search,Plus,ChevronRight,ChevronDown,ChevronUp,ChevronsUpDown,ChevronsDownUp,MoreHorizontal,Menu,X,Save,Pencil,MessageSquare,Send,Trash2,ImagePlus,UploadCloud,PanelLeftClose,PanelRightClose,History,ArrowRight,Code2,List,Network,LayoutGrid,GripVertical,ExternalLink,Copy,CircleHelp,Library} from 'lucide-react';
import QuickResults from './QuickResults';
import type {SearchMode,SearchRequest} from '@/lib/quick-search';
import {InsertTable} from './ExpandableTable';
import {serialize as tableFence} from '../lib/smart-codec.mjs';
import SecretManager,{SecretButton} from './SecretManager';
import Dictionary,{SelectionTools} from './Dictionary';
import AppHeader from './AppHeader';
import AppBrand from './AppBrand';
import type {Folder as FolderType,DocInfo,DocKind,Comment,Asset,Settings} from '@/lib/types';
import {ArrowDownUp} from 'lucide-react';
import {ErdWorkspace} from './ErdWorkspace';
import {SourceNavigation} from './SourceNavigation';
import {useSourceSync} from './useSourceSync';
import {looksLikeOpenApi} from '@/lib/spec';
import Markdown,{blockId} from './Markdown';import SourceEditor,{type EditorRef,type Format,type ImagePaste,type SourceLang,formatting} from './SourceEditor';import {Tooltip,Ellipsis} from './Tooltip';
import ArtifactViewer from './artifacts/ArtifactViewer';
import {viewerFor} from '@/lib/viewer-registry';
import DocBody from './DocBody';import ResourceLibrary from './ResourceLibrary';import ImageEditor,{type ImageEditorHandle} from './ImageEditor';import {assetKind,validateAsset} from '@/lib/assets';
import {FolderMark,IconPicker} from './FolderMark';
import {useKeymap} from './KeymapProvider';
import {CommandKeys,CommandTip} from './Keys';
import HeadingSelect from './HeadingSelect';
import TableOfContents,{TableOfContentsActions,useTableOfContents} from './TableOfContents';
import type {VisualEditorRef} from './VisualEditor';
import {extractHeadings,headingSelector,splitMarkdown,type Heading} from '@/lib/headings';
import {KeymapDialog} from './KeymapDialog';
import HistoryDialog from './HistoryDialog';
import StorageDialog from './StorageDialog';
import LibraryTools from './LibraryTools';
import AppearanceDialog from './AppearanceDialog';
import WorkspaceLoading from './WorkspaceLoading';
import {syncAppearanceFromSettings,useUiAppearance} from '@/lib/ui-theme';
import {useApiError,useLocale} from './LocaleProvider';
import BackupDialog,{downloadBackup} from './BackupDialog';
import HelpMenu from './HelpMenu';
import {reconcileViews} from '@/lib/preview-views';
import {atlasJson,loadAtlasSession,peekAtlasSession,type AtlasSession} from '@/lib/atlas-client';
import {mediaUrl} from '@/lib/media-url';
import {LAYOUT,useLayoutBand} from '@/lib/layout-breakpoints';
import {documentStarter} from '@/lib/document-starter';
import './new-document.css';
function VisualEditorLoading(){const {t}=useLocale();return <div className="empty">{t('editor.loading.visual')}</div>;}
// This client-only dynamic import keeps ProseMirror/Tiptap out of the Next SSR graph.
const VisualEditor=dynamic(()=>import('./VisualEditor'),{ssr:false,loading:()=> <VisualEditorLoading/>});
const CommentField=dynamic(()=>import('./CommentField'),{ssr:false});
const NewDocumentEditor=dynamic(()=>import('./NewDocumentEditor'),{ssr:false});
const NEW_DOC_KINDS=['md','yaml','sql','dbml','json','html'] as const;
type SidebarSection='hidden'|'pinned'|'topics';
const DEFAULT_SIDEBAR_SECTIONS:SidebarSection[]=['hidden','pinned','topics'];
const DEFAULTS:Settings={theme:'system',leftWidth:265,rightWidth:335,pinnedFolders:[],hiddenFolders:[],sidebarSectionOrder:DEFAULT_SIDEBAR_SECTIONS,keymap:{}};
function normalizeSidebarSections(value:unknown):SidebarSection[]{const allowed=new Set<SidebarSection>(['hidden','pinned','topics']);if(!Array.isArray(value))return [...DEFAULT_SIDEBAR_SECTIONS];const next=value.filter((x):x is SidebarSection=>allowed.has(x as SidebarSection));for(const id of DEFAULT_SIDEBAR_SECTIONS)if(!next.includes(id))next.push(id);return next;}
async function api<T>(url:string,init?:RequestInit):Promise<T>{return atlasJson<T>(url,init);}
const payload=(o:unknown):RequestInit=>({headers:{'Content-Type':'application/json'},body:JSON.stringify(o)});
const esc=(s:string)=>encodeURIComponent(s);
const ext=splitMarkdown;
type EditorMode='visual'|'source'|'split'|'preview'|'visual-split'|'visual-preview';


function DraftPreview({source,split,kind,docId,dark,findBlock}:{
 source:string;split:boolean;kind:DocKind;docId:string;dark:boolean;findBlock:string;
}){
 const [draft,setDraft]=useState(source);
 useEffect(()=>{
  if(!split){setDraft(source);return;}
  const timer=setTimeout(()=>setDraft(source),300);
  return ()=>clearTimeout(timer);
 },[source,split]);
 const value=split?draft:source;
 return useMemo(()=>kind==='md'
  ?<Markdown content={ext(value).body} docId={docId} dark={dark} findBlock={findBlock}/>
  :<DocBody kind={kind} source={value} docId={docId} dark={dark} compact/>,[value,kind,docId,dark,findBlock]);
}
const MODE_KEY='atlas-doc-mode';
type RightTab='comments'|'toc';
type PanelPrefs={left:boolean;right:boolean;hiddenOpen:boolean;pinOpen:boolean;topicOpen:boolean;tab:RightTab;collapsed:string[]};
const defaultPanels:PanelPrefs={left:true,right:true,hiddenOpen:false,pinOpen:true,topicOpen:true,tab:'toc',collapsed:[]};
const panelKey=(scope:string)=>'atlas:panels:v1:'+scope;
function treeIndent(level:number){
 return Math.min(level,2)*12+Math.max(0,level-2)*6;
}
function readPanels(scope:string):PanelPrefs{
 try{
  const saved=JSON.parse(localStorage.getItem(panelKey(scope))||'null');
  if(!saved)return defaultPanels;
  const prefs={...defaultPanels};
  for(const key of ['left','right','hiddenOpen','pinOpen','topicOpen'] as const){
   if(typeof saved[key]==='boolean')prefs[key]=saved[key];
  }
  if(saved.tab==='comments')prefs.tab='comments';
  if(Array.isArray(saved.collapsed))prefs.collapsed=saved.collapsed.filter((id:unknown)=>typeof id==='string');
  return prefs;
 }catch{return defaultPanels;}
}
const DEFAULT_RIGHT_TABS:RightTab[]=['toc','comments'];
const RIGHT_TAB_KEY='atlas-right-tab-order';
function readRightTabs():RightTab[]{try{const saved=JSON.parse(localStorage.getItem(RIGHT_TAB_KEY)||'null');if(Array.isArray(saved)&&saved.length===2&&saved.includes('toc')&&saved.includes('comments'))return saved as RightTab[];}catch{/* bộ nhớ trình duyệt đầy hoặc bị chặn */}return DEFAULT_RIGHT_TABS;}
function writeRightTabs(order:RightTab[]){try{localStorage.setItem(RIGHT_TAB_KEY,JSON.stringify(order));}catch{/* bộ nhớ trình duyệt đầy hoặc bị chặn */}}
function readDocMode(id:string):EditorMode|null{try{const map=JSON.parse(localStorage.getItem(MODE_KEY)||'{}') as Record<string,string>;const mode=map[id];return mode==='visual'||mode==='source'||mode==='split'||mode==='preview'||mode==='visual-split'||mode==='visual-preview'?mode:null;}catch{return null;}}
function writeDocMode(id:string,mode:EditorMode){try{const map=JSON.parse(localStorage.getItem(MODE_KEY)||'{}') as Record<string,string>;map[id]=mode;localStorage.setItem(MODE_KEY,JSON.stringify(map));}catch{/* bộ nhớ trình duyệt đầy hoặc bị chặn */}}
function pickMode(id:string,kind:DocKind|undefined,raw:string):EditorMode{const saved=readDocMode(id);if(kind==='dbml'&&!saved)return 'split';if(kind&&kind!=='md')return saved==='split'&&(kind==='dbml'||kind==='html'||looksLikeOpenApi(raw))?'split':saved==='preview'?'preview':'source';return saved==='visual-preview'?'visual-split':saved==='preview'?'split':saved??'visual';}
function QueryWatch({onQuery}:{onQuery:(q:string,comment:string)=>void}){const params=useSearchParams();const q=params.get('q')||'',comment=params.get('comment')||'';useEffect(()=>{onQuery(q,comment);},[q,comment,onQuery]);return null;}
export default function Workspace(){const {t,formatDate,compareText,lowerText}=useLocale();const apiError=useApiError();const orderBy=useCallback(<T extends {title:string;id?:string;path?:string}>(items:T[],order:string[]=[])=>{const map=new Map(order.map((x,i)=>[x,i]));return [...items].sort((a,b)=>(map.get(a.id||a.path||'')??1e9)-(map.get(b.id||b.path||'')??1e9)||compareText(a.title,b.title));},[compareText]);const stamp=useCallback((iso:string)=>formatDate(iso),[formatDate]);const path=usePathname(),router=useRouter();const docId=path.startsWith('/docs/')?decodeURI(path.slice(6)):'';const folderId=path.startsWith('/folders/')?decodeURI(path.slice(9)):'';const mediaPage=path==='/media',dictionaryPage=path==='/dictionary',secretsPage=path==='/secrets';
 const [session,setSession]=useState<AtlasSession|null>(null),[sessionReady,setSessionReady]=useState(false),[disconnected,setDisconnected]=useState(false),[draftKeep,setDraftKeep]=useState('');
 const [docs,setDocs]=useState<DocInfo[]>([]),[folders,setFolders]=useState<FolderType[]>([]),[readerDoc,setDoc]=useState<DocInfo|null>(null),[settings,setSettings]=useState<Settings>(DEFAULTS),[orders,setOrders]=useState<Record<string,string[]>>({});
 // Keep the last reader mounted during navigation. Only the matching document can be acted on.
 const doc=readerDoc?.id===docId?readerDoc:null;
 const switching=!!docId&&!!readerDoc&&!doc;
 const [loaded,setLoaded]=useState(false),[panels,setPanels]=useState(defaultPanels),[rightOverride,setRightVisible]=useState<boolean>(),[mobileNav,setMobileNav]=useState(false),[menu,setMenu]=useState<{path:string;x:number;y:number}|null>(null);
 const [fileMenu,setFileMenu]=useState<{id:string;x:number;y:number}|null>(null);
 const [renameFile,setRenameFile]=useState<DocInfo|null>(null),[alias,setAlias]=useState(''),[renameBusy,setRenameBusy]=useState(false);
 const {isDark:dark}=useUiAppearance();
 const layout=useLayoutBand();
 const leftVisible=layout.overlayPanels||panels.left;
 const rightVisible=rightOverride??(!layout.overlayPanels&&panels.right);
 const {hiddenOpen,pinOpen,topicOpen}=panels;
 const collapsed=useMemo(()=>new Set(panels.collapsed),[panels.collapsed]);
 const remember=(patch:Partial<PanelPrefs>)=>{
  const next={...panels,...patch};
  setPanels(next);
  if(session?.libraryId&&session.libraryId!=='unknown'){
   try{localStorage.setItem(panelKey(session.libraryId),JSON.stringify(next));}catch{/* Storage unavailable. */}
  }
 };
 const [search,setSearch]=useState<SearchRequest|null>(null);
 const [tableSearch,setTableSearch]=useState(''),[onlyPinned,setOnlyPinned]=useState(false),[findOpen,setFindOpen]=useState(false),[findQuery,setFindQuery]=useState(''),[findIndex,setFindIndex]=useState(0),[findCount,setFindCount]=useState(0),[findBlock,setFindBlock]=useState(''),[jumpQ,setJumpQ]=useState(''),[jumpCommentId,setJumpCommentId]=useState('');
 const takeQuery=useCallback((q:string,comment:string)=>{setJumpQ(q);setJumpCommentId(comment);},[]);
 const [dialog,setDialog]=useState<'folder'|'document'|'media'|'history'|'backup'|'storage'|'keymap'|'appearance'|'treeTips'|'commentTips'|null>(null),[backupPick,setBackupPick]=useState(0),[newParent,setNewParent]=useState(''),[newTitle,setNewTitle]=useState(''),[newKind,setNewKind]=useState<DocKind>('md'),[cover,setCover]=useState<string|null>(null),[icon,setIcon]=useState<string|null>(null),[iconQuery,setIconQuery]=useState(''),[editFolder,setEditFolder]=useState<string|null>(null),[imagePurpose,setImagePurpose]=useState<'cover'|'insert'>('insert');
 const [drafts,setDrafts]=useState<Partial<Record<DocKind,string>>>({});
 const draftSource=dialog==='document'?(drafts[newKind]??documentStarter(newKind,newTitle.trim()||t('doc.kind.'+newKind))):'';
 const draftDirty=dialog==='document'&&Object.keys(drafts).length>0;
 const [formBusy,setFormBusy]=useState(false);const formLock=useRef(false);
 const [source,setSource]=useState(''),[editing,setEditing]=useState(false),[mode,setMode]=useState<EditorMode>('visual'),[saving,setSaving]=useState(false),[error,setError]=useState(''),[toast,setToast]=useState('');
 const [comments,setComments]=useState<Comment[]>([]),[commentDraft,setCommentDraft]=useState(''),[anchor,setAnchor]=useState<{quote:string;blockId:string}|null>(null),[activeComment,setActiveComment]=useState<string|null>(null),[activeHeading,setActiveHeading]=useState(''),[rightTab,setRightTab]=useState<RightTab>('toc'),[rightTabOrder,setRightTabOrder]=useState<RightTab[]>(()=>typeof window==='undefined'?DEFAULT_RIGHT_TABS:readRightTabs()),[editingComment,setEditingComment]=useState<string|null>(null),[editDraft,setEditDraft]=useState(''),[composerOpen,setComposerOpen]=useState(false),[askState,setAskState]=useState<{title:string;body:string;ok:string;danger?:boolean}|null>(null);
 const [linkData,setLinkData]=useState<{incoming:DocInfo[];outgoing:DocInfo[];related:DocInfo[]}|null>(null);
 const [stats,setStats]=useState({docs:0,folders:0,topics:0,comments:0,assets:0}),[docPending,setDocPending]=useState(false);
 const km=useKeymap();const actions=useRef<Record<string,()=>void>>({});const editorRef=useRef<EditorRef|null>(null),workspaceBodyRef=useRef<HTMLDivElement>(null),readerRef=useRef<HTMLDivElement>(null),commentRef=useRef<{focus:()=>void}|null>(null),askRef=useRef<((ok:boolean)=>void)|null>(null),findRef=useRef<HTMLInputElement>(null),jumped=useRef(''),scrolled=useRef(''),pasteInsert=useRef<((markdown:string)=>void)|null>(null),pasteUrl=useRef<string|null>(null),pasteEditor=useRef<ImageEditorHandle>(null),historyRestoreRef=useRef<(()=>void)|null>(null);
 const resourcePickerRef=useRef<HTMLDivElement>(null);
 const editorAreaRef=useRef<HTMLDivElement>(null),visualEditorRef=useRef<VisualEditorRef|null>(null);
 const [sourceHeading,setSourceHeading]=useState(0);
 const tocHeadings=useMemo(()=>doc?.kind==='md'?extractHeadings(editing?source:doc.raw||doc.content||''):[],[doc,editing,source]);
 const tocState=useTableOfContents(tocHeadings,docId);
 const [paste,setPaste]=useState<{url:string;gif:boolean}|null>(null);
 const changed=!!doc&&source!==doc.raw;const workspaceDirty=!!(editing&&changed||commentDraft.trim()||editingComment&&editDraft!==comments.find(c=>c.id===editingComment)?.content||paste||draftDirty);const findFolder=(id:string)=>folders.find(f=>f.path===id),root=folders.filter(f=>f.depth===1),currentFolder=findFolder(folderId);
 useEffect(()=>{
  if(!sessionReady||session?.mode!=='library'||session.folderMode||disconnected)return;
  const tick=()=>void api('/api/backup/tick',{method:'POST'}).catch(e=>notify(apiError(e)));
  tick();const timer=setInterval(tick,3600000);
  return()=>clearInterval(timer);
 },[sessionReady,session?.mode,session?.folderMode,disconnected]);
 useEffect(()=>{
  if(!workspaceDirty||session?.folderMode)return;
  const ids=Array.from(new Set(Array.from([source,commentDraft,editDraft].join('\n').matchAll(/\/api\/media\/([a-f0-9-]{36})/gi),m=>m[1])));
  if(!ids.length)return;
  const protect=()=>void api('/api/storage/draft',{method:'POST',body:JSON.stringify({ids})}).catch(e=>notify(apiError(e)));
  const delay=setTimeout(protect,200),timer=setInterval(protect,60000);
  return()=>{clearTimeout(delay);clearInterval(timer);};
 },[workspaceDirty,source,commentDraft,editDraft,session?.folderMode]);
 const openLibrariesPanel=async()=>{if(workspaceDirty){if(!await ask({title:t('dialogs.discardEdit.title'),body:t('dialogs.discardEdit.body'),ok:t('common.discardChanges'),danger:true}))return;setSource(doc?.raw||'');setEditing(false);setCommentDraft('');setEditingComment(null);setEditDraft('');closePaste();}router.push('/projects');};
 const kind:DocKind=doc?.kind||'md',textDoc=kind!=='md',canSplit=!textDoc||kind==='dbml'||kind==='html'||looksLikeOpenApi(doc?.raw||'')||looksLikeOpenApi(source),sourceLang:SourceLang=kind==='md'?'markdown':kind;
 const isVisual=!textDoc&&(mode==='visual'||mode==='visual-split');
 const isSplit=canSplit&&(mode==='split'||mode==='visual-split');
 const previewOnly=textDoc&&mode==='preview';
 const shownMode=previewOnly?'preview':isVisual?'visual':isSplit?'split':'source';
 const crumbTitle=secretsPage?t('vault.title'):mediaPage?t('workspace.resources.titleLong'):dictionaryPage?t('terms.title'):docId?(doc?.id===docId?doc.title:docs.find(d=>d.id===docId)?.title||t('common.loading')):(currentFolder?.title||(folderId||t('workspace.library.titleLong')));
 const sortedFolders=(items:FolderType[],parent:string)=>orderBy(items,orders['folders:'+parent]);const sortedDocs=(items:DocInfo[],parent:string)=>orderBy(items,orders['docs:'+parent]);
 const notify=(s:string)=>{setToast(s);setTimeout(()=>setToast(t=>t===s?'':t),3500);};
 const ask=(opts:{title:string;body:string;ok:string;danger?:boolean})=>new Promise<boolean>(resolve=>{if(askRef.current){resolve(false);return;}askRef.current=resolve;setAskState(opts);});
 const answerAsk=(ok:boolean)=>{const done=askRef.current;askRef.current=null;setAskState(null);done?.(ok);};
 const toggleLibrary=()=>{
  if(layout.overlayPanels){
   if(!mobileNav)setRightVisible(false);
   setMobileNav(!mobileNav);
  }else remember({left:!leftVisible});
 };
 const toggleRightPanel=()=>{
  if(!rightVisible)setMobileNav(false);
  setRightVisible(!rightVisible);
  if(!layout.overlayPanels)remember({right:!rightVisible});
 };
 const chooseTab=(tab:RightTab)=>{
  setMobileNav(false);
  setRightVisible(true);
  setRightTab(tab);
  remember(layout.overlayPanels?{tab}:{tab,right:true});
 };
 const reload=async()=>{try{const [dd,ff,oo,st]=await Promise.all([api<DocInfo[]>('/api/docs'),api<FolderType[]>('/api/folders'),api<Record<string,string[]>>('/api/order'),api<typeof stats>('/api/dashboard')]);setDocs(dd);
 const scope=peekAtlasSession()?.libraryId;
 if(scope){const ids=new Set(dd.map(d=>d.id));void reconcileViews(scope,row=>ids.has(row.doc)?undefined:false).catch(()=>{});}
 setFolders(ff);setOrders(oo);setStats(st);}catch(e){setError((e as Error).message);}finally{setLoaded(true);}};
 useEffect(()=>{let cancel=false;loadAtlasSession(true).then(s=>{if(cancel)return;const prefs=readPanels(s.libraryId);setPanels(prefs);setRightTab(prefs.tab);setSession(s);setSessionReady(true);sessionStorage.removeItem('atlas-source-opened');sessionStorage.removeItem('atlas-project-opened');// Only show the project manager when no project is open or a switch failed — never on every reload.
if(s.mode==='manager'){router.replace('/projects');return;}void reload();api<Settings>('/api/settings').then(x=>{if(cancel)return;setSettings({...x,sidebarSectionOrder:normalizeSidebarSections(x.sidebarSectionOrder),pinnedFolders:Array.isArray(x.pinnedFolders)?x.pinnedFolders:[],hiddenFolders:Array.isArray(x.hiddenFolders)?x.hiddenFolders:[]});syncAppearanceFromSettings(x);}).catch(e=>{if(!cancel)setError((e as Error).message);});}).catch(e=>{if(cancel)return;setError((e as Error).message);setSession({runtimeId:'dev',libraryId:'unknown',libraryRoot:null,mode:'library'});setSessionReady(true);void reload();});return()=>{cancel=true;};},[]);
 useEffect(()=>{const onDisconnect=()=>{setDisconnected(true);if(editing&&source)setDraftKeep(source);};window.addEventListener('atlas:disconnected',onDisconnect);return()=>window.removeEventListener('atlas:disconnected',onDisconnect);},[editing,source]);
 useEffect(()=>()=>{if(pasteUrl.current)URL.revokeObjectURL(pasteUrl.current);},[]);
 useEffect(()=>{setMobileNav(false);},[path]);
 useEffect(()=>{
  setMobileNav(false);setRightVisible(undefined);
 },[layout.overlayPanels]);
 useEffect(()=>{if(composerOpen)commentRef.current?.focus();},[composerOpen]);
 useEffect(()=>{setEditing(false);setActiveComment(null);setActiveHeading('');setAnchor(null);setEditingComment(null);setComposerOpen(false);setComments([]);setLinkData(null);if(pasteUrl.current){URL.revokeObjectURL(pasteUrl.current);pasteUrl.current=null;pasteInsert.current=null;setPaste(null);}if(!docId){setDoc(null);setDocPending(false);return;}setSource('');setDocPending(true);let cancel=false;api<DocInfo|null>('/api/docs/'+docId).then(x=>{if(cancel)return;setDoc(x);setSource(x?.raw||'');setMode(pickMode(docId,x?.kind,x?.raw||''));}).catch(e=>{if(!cancel){setDoc(null);setError((e as Error).message);}}).finally(()=>{if(!cancel)setDocPending(false);});api<Comment[]>('/api/comments?docId='+esc(docId)).then(x=>{if(!cancel)setComments(x);}).catch(()=>{});api<typeof linkData>('/api/links?id='+esc(docId)).then(x=>{if(!cancel)setLinkData(x);}).catch(()=>{});return()=>{cancel=true;};},[docId]);
 // A refresh restores the tree as saved. Navigating to another document reveals its path.
 const initialRoute=useRef(true);
 useEffect(()=>{
  if(!sessionReady)return;
  if(initialRoute.current){
   initialRoute.current=false;
   const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
   if(navigation?.type==='reload'&&new URL(navigation.name).pathname===location.pathname)return;
  }
  if(!docId)return;
  const remaining=panels.collapsed.filter(id=>!docId.startsWith(id+'/'));
  if(remaining.length!==panels.collapsed.length)remember({collapsed:remaining});
 },[sessionReady,docId]);
 const canAddChild=(id:string)=>!!id&&(session?.folderMode||id.split('/').length<MAX_FOLDER_DEPTH);
 const updatePrefs=(v:Partial<Settings>)=>{const merged={...settings,...v};setSettings(merged);api<Settings>('/api/settings',{method:'PATCH',...payload(v)}).catch(e=>notify(String(e)));};
 const hidden=(id:string)=>settings.hiddenFolders.some(x=>id===x||id.startsWith(x+'/'));
 const changeFolders=(ids:string[],open:boolean)=>{
  const next=new Set(collapsed);
  for(const id of ids)if(open)next.delete(id);else next.add(id);
  remember({collapsed:folders.map(f=>f.path).filter(path=>next.has(path))});
 };
 const branch=(id:string,open:boolean)=>changeFolders(folders.filter(f=>f.path===id||f.path.startsWith(id+'/')).map(f=>f.path),open);
 const allBranches=(open:boolean)=>remember({collapsed:open?[]:folders.map(f=>f.path)});
 const pin=(id:string)=>updatePrefs({pinnedFolders:settings.pinnedFolders.includes(id)?settings.pinnedFolders.filter(x=>x!==id):[...settings.pinnedFolders,id]});
 const hide=(id:string)=>updatePrefs({hiddenFolders:hidden(id)?settings.hiddenFolders.filter(x=>x!==id&&!id.startsWith(x+'/')):[...settings.hiddenFolders,id]});
 const folderSearch=(id:string|null,mode:SearchMode='all',text='')=>{setSearch({scope:id,mode,query:text});setMenu(null);};
 const chooseMode=(tab:EditorMode)=>{setMode(tab);if(docId)writeDocMode(docId,tab);};
 const formatSamples={text:t('editor.insertSample.text'),listItem:t('editor.insertSample.listItem'),task:t('editor.insertSample.task'),col1:t('editor.insertSample.col1'),col2:t('editor.insertSample.col2')};
 const sync=useSourceSync(docId,source,!doc?'idle':editing?(isSplit&&isVisual?'visual-split':shownMode):'read',tocHeadings,readerRef,editorAreaRef,visualEditorRef,setActiveHeading,()=>{chooseMode(canSplit?'split':'source');setEditing(true)},!textDoc);
 const closeSource=async()=>{
   if(changed&&!await ask({title:t('dialogs.discardEdit.title'),body:t('dialogs.discardEdit.body'),ok:t('common.discardChanges'),danger:true}))return;
   setEditing(false);
   setSource(doc?.raw||'');
 };
 const diagramLine=useRef('');
 useEffect(()=>{
   if(!doc||session?.readOnly||doc.kind!=='sql')return;
   const line=Number(new URLSearchParams(window.location.search).get('line'));
   if(!Number.isSafeInteger(line)||line<1||line>source.split('\n').length)return;
   const target=doc.id+'#'+line;
   if(diagramLine.current===target)return;
   diagramLine.current=target;
   sync.go(line);
 },[doc?.id,session?.readOnly]);
 const findBar=findOpen&&<div className="find-bar"><Search size={14}/><UiInput ref={findRef} value={findQuery} placeholder={t('editor.find.placeholder')} data-keymap-find="" data-keymap-allow="find" onChange={e=>{setFindQuery(e.target.value);setFindIndex(0);}}/><span>{findCount?(((findIndex%findCount)+findCount)%findCount)+1:0}/{findCount}</span><UiButton type="button" aria-label={t('editor.find.prev')} onClick={()=>setFindIndex(i=>i-1)}><ChevronUp size={16}/></UiButton><UiButton type="button" aria-label={t('editor.find.next')} onClick={()=>setFindIndex(i=>i+1)}><ChevronDown size={16}/></UiButton><UiButton type="button" aria-label={t('editor.find.close')} onClick={()=>setFindOpen(false)}><X size={16}/></UiButton></div>;
 const splitTools=isSplit&&<>
     {!textDoc&&<Tooltip content={t('editor.find.placeholder')}><UiButton className="icon" aria-label={t('editor.find.placeholder')} onClick={()=>{setFindOpen(true);requestAnimationFrame(()=>findRef.current?.select())}}><Search size={16}/></UiButton></Tooltip>}
     <Tooltip content={t('editor.syncScroll')}><UiButton className="icon" aria-label={t('editor.syncScroll')} aria-pressed={sync.enabled} onClick={sync.toggle}><ArrowDownUp size={16}/></UiButton></Tooltip>
 </>;
 const formatFile=(name:Format)=>{if(shownMode==='source'||shownMode==='split')editorRef.current?.format(name);else{setMode('source');setSource(x=>x+'\n'+formatting(name,'',formatSamples));}};
 const saveTable=useMemo(()=>{
  if(!doc?.raw||!doc.version||!doc.content||!doc.raw.endsWith(doc.content))return undefined;
  const prefix=doc.raw.slice(0,-doc.content.length);
  return async(body:string)=>{
   const d=await api<DocInfo>('/api/docs/'+doc.id,{method:'PUT',...payload({raw:prefix+body,version:doc.version})});
   setDoc(d);setSource(d.raw||'');notify(t('toast.doc.saved'));router.refresh();
   void reload().catch(e=>notify(apiError(e)));
  };
 },[doc]);
 const insertTable=<InsertTable insert={async data=>{
   // Append outside front matter and existing fenced blocks.
   const fence='\n\n'+tableFence(data)+'\n\n';
   setSource(v=>v+fence);
 }}/>;
 const latestDraft=useRef({docId,source,editing});
 useLayoutEffect(()=>{latestDraft.current={docId,source,editing};},[docId,source,editing]);
 const changeDoc=async(closeAfterSave=false)=>{
   if(!doc||saving||!changed)return;
   setSaving(true);
   try{
     const d=await api<DocInfo>('/api/docs/'+doc.id,{method:'PUT',...payload({raw:source,version:doc.version})});
     const latest=latestDraft.current;
     if(latest.docId===docId){
       setDoc(d);
       // Keep edits made while the request was in flight.
       if(!latest.editing||latest.source===source){
         setSource(d.raw||'');
         if(closeAfterSave)setEditing(false);
       }
     }
     await reload();
     notify(t('toast.doc.saved'));
     router.refresh();
   }catch(e){notify((e as Error).message);}
   finally{setSaving(false);}
 };
 const createFolder=async()=>{if(formLock.current)return;formLock.current=true;setFormBusy(true);try{if(editFolder){if(!await ask({title:t('dialogs.saveFolder.title'),body:t('dialogs.saveFolder.body'),ok:t('common.save')}))return;await api('/api/folders',{method:'PATCH',...payload({path:editFolder,title:newTitle,imageId:cover,icon})});}else await api('/api/folders',{method:'POST',...payload({parent:newParent,title:newTitle,imageId:cover,icon})});setDialog(null);await reload();notify(t('toast.folder.saved'));}catch(e){notify((e as Error).message);}finally{formLock.current=false;setFormBusy(false);}};
 const createDoc=async()=>{if(formLock.current)return;formLock.current=true;setFormBusy(true);try{const d=await api<DocInfo>('/api/docs',{method:'POST',...payload({folder:newParent||root[0]?.path,title:newTitle,kind:newKind,raw:draftSource})});setDialog(null);setDrafts({});await reload();router.push('/docs/'+d.id);}catch(e){notify((e as Error).message);}finally{formLock.current=false;setFormBusy(false);}};
 const closeNewDoc=async()=>{
   if(formLock.current)return;
   if(draftDirty&&!await ask({title:t('dialogs.discardEdit.title'),body:t('dialogs.discardEdit.body'),ok:t('common.discardChanges'),danger:true}))return;
   setDialog(null);
   setDrafts({});
 };
 const removeDoc=async()=>{if(!doc||doc.artifact)return;if(!await ask({title:t('dialogs.deleteDoc.title'),body:t(session?.folderMode?'dialogs.deleteDoc.body':'maintenance.move'),ok:t('common.delete'),danger:true}))return;try{await api('/api/docs/'+doc.id,{method:'DELETE'});const parent=doc.category;await reload();router.push(parent?'/folders/'+parent:'/workspace');notify(t('toast.doc.deleted'));}catch(e){notify((e as Error).message);}};
 const removeFolder=async(id:string)=>{setMenu(null);if(!await ask({title:t('dialogs.deleteFolder.title'),body:t(session?.folderMode?'dialogs.deleteFolder.body':'maintenance.move'),ok:t('common.delete'),danger:true}))return;try{await api('/api/folders?path='+esc(id),{method:'DELETE'});const parent=id.split('/').slice(0,-1).join('/');await reload();if(folderId===id||folderId.startsWith(id+'/'))router.push(parent?'/folders/'+parent:'/workspace');notify(t('toast.folder.deleted'));}catch(e){notify((e as Error).message);}};
 const beginFolder=(parent='',edit:string|null=null)=>{setEditFolder(edit);setNewParent(parent);setNewTitle(edit?findFolder(edit)?.title||'':'');setCover(edit?findFolder(edit)?.imageId||null:null);setIcon(edit?findFolder(edit)?.icon||null:null);setIconQuery('');setDialog('folder');setMenu(null);};
 const beginDoc=(parent='')=>{setNewParent(parent||folderId||root[0]?.path||'');setNewTitle('');setNewKind('md');setDrafts({});setDialog('document');setMenu(null);};
 const openMedia=(purpose:'cover'|'insert')=>{setImagePurpose(purpose);setDialog('media');};
 const insertImage=(a:Asset)=>{const image=assetKind(a.mimeType)==='image';if(imagePurpose==='cover'){if(!image)return;setCover(a.id);setDialog('folder');return;}if((doc?.kind||'md')!=='md'){setDialog(null);notify(t('toast.insertResource.mdOnly'));return;}const label=(image?a.alt:a.filename).replace(/[\\[\]]/g,'\\$&').replace(/[\r\n]/g,' ');const tag=viewerFor(a.filename)?'\n```artifact\n'+JSON.stringify({name:a.filename,src:'/api/media/'+a.id})+'\n```\n':`\n${image?'!':''}[${label}](/api/media/${a.id}${image?'':'?download=1'})\n`;setEditing(true);setMode('source');setSource(v=>v+tag);setDialog(null);notify(t('toast.insertResource.done'));};
 function closePaste(){if(pasteUrl.current)URL.revokeObjectURL(pasteUrl.current);pasteUrl.current=null;pasteInsert.current=null;setPaste(null);}
 const beginPaste:ImagePaste=(file,insert)=>{if(pasteUrl.current||textDoc||!editing)return;let named:File;try{const type=file.type==='image/jpeg'||file.type==='image/png'||file.type==='image/webp'||file.type==='image/gif'?file.type:'';if(!type)throw Error(t('errors.asset.unsupportedType'));const ext=type==='image/jpeg'?'jpg':type.slice('image/'.length);named=new File([file],`anh-dan.${ext}`,{type});validateAsset(named,true);}catch(e){notify((e as Error).message);return;}pasteInsert.current=insert;const url=URL.createObjectURL(named);pasteUrl.current=url;setPaste({url,gif:named.type==='image/gif'});};
 async function savePaste(file:File){const body=new FormData();body.set('file',file);body.set('alt',t('editor.paste.altDefault'));body.set('source','paste');const asset=await api<Asset>('/api/media',{method:'POST',body});const tag='\n!['+t('editor.paste.altDefault')+'](/api/media/'+asset.id+')\n';const insert=pasteInsert.current;if(insert)insert(tag);else setSource(v=>v+tag);setEditing(true);closePaste();notify(t('toast.insertImage.done'));}
 const updateComments=async()=>{if(docId)setComments(await api<Comment[]>('/api/comments?docId='+esc(docId)));};
 const sendComment=async()=>{if(!docId||!commentDraft.trim())return;try{const c=await api<Comment>('/api/comments',{method:'POST',...payload({docId,content:commentDraft,quote:anchor?.quote||'',blockId:anchor?.blockId||''})});setCommentDraft('');setAnchor(null);setComposerOpen(false);await updateComments();selectComment(c.id);notify(t('toast.comment.saved'));}catch(e){notify((e as Error).message);}};
 const selectComment=useCallback((id:string)=>{setActiveComment(id);setRightVisible(true);setRightTab('comments');requestAnimationFrame(()=>{const el=document.getElementById('thread-'+id);el?.scrollIntoView({behavior:'smooth',block:'nearest'});el?.focus({preventScroll:true});});},[]);
 const reorderRightTabs=(from:string,to:string)=>{setRightTabOrder(prev=>{const i=prev.indexOf(from as RightTab),j=prev.indexOf(to as RightTab);if(i<0||j<0||i===j)return prev;const next=[...prev];[next[i],next[j]]=[next[j],next[i]];writeRightTabs(next);return next;});};
 const jumpComment=(c:Comment)=>{selectComment(c.id);
  if(editing&&shownMode==='source'&&c.quote){
   const at=source.indexOf(c.quote);
   if(at>=0)sync.move(source.slice(0,at).split('\n').length,at-source.lastIndexOf('\n',at-1));
   return;
  }
  const root=editing?editorAreaRef.current?.querySelector('.preview'):readerRef.current;const element=root?.querySelector(`[data-block="${c.blockId}"]`)||Array.from(root?.querySelectorAll('[data-block]')||[]).find(x=>!!c.quote&&x.textContent?.includes(c.quote));if(element instanceof HTMLElement){setFindBlock(element.dataset.block||'');if(editing){sync.locate(element);return}element.scrollIntoView({behavior:'smooth',block:'center'});}};
 // Keep the selected heading through smooth scrolling, including short final sections.
 const headingJump=useRef<number|null>(null);
 const endHeadingJump=useCallback(()=>{
  if(headingJump.current!==null)window.clearTimeout(headingJump.current);
  headingJump.current=null;
 },[]);
 const holdHeadingJump=useCallback(()=>{
  endHeadingJump();
  // Fallback for browsers without scrollend and jumps that don't move the reader.
  headingJump.current=window.setTimeout(endHeadingJump,180);
 },[endHeadingJump]);
 const jumpHeading=(heading:Heading,index:number)=>{
  setActiveHeading(heading.id);
  if(editing&&(shownMode==='source'||shownMode==='split')){sync.move(heading.line,1,true);return;}
  if(editing&&shownMode==='visual'){visualEditorRef.current?.jumpToHeading(index);if(isSplit)sync.move(heading.line,1,false,'source');return;}
  const root=editing?editorAreaRef.current?.querySelector('.preview .markdown-body'):readerRef.current?.querySelector('.markdown-body');
  const element=Array.from(root?.querySelectorAll<HTMLElement>(headingSelector)||[]).find(node=>node.id===heading.id);
  if(element&&!editing)holdHeadingJump();
  element?.scrollIntoView({behavior:'smooth',block:'start'});
 };
 useEffect(()=>{
  const root=readerRef.current;
  if(!root||editing||!doc)return;
  const body=root.querySelector('.markdown-body');
  const heads=Array.from(body?.querySelectorAll<HTMLElement>(headingSelector)||[]).filter(node=>node.id);
  if(!body||!heads.length){setActiveHeading('');return;}
  let frame=0;
  const pick=()=>{
   frame=0;
   if(headingJump.current!==null)return;
   // Use the last heading above the reading line, including long sections with no visible heading.
   const line=root.getBoundingClientRect().top+Math.max(22,root.clientHeight*0.1);
   let low=0,high=heads.length;
   while(low<high){
    const middle=(low+high)>>>1;
    if(heads[middle].getBoundingClientRect().top<=line)low=middle+1;
    else high=middle;
   }
   setActiveHeading(heads[Math.max(0,low-1)].id);
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(pick);};
  const resize=new ResizeObserver(schedule);
  resize.observe(body);
  resize.observe(root);
  const onScroll=()=>{
   if(headingJump.current!==null)holdHeadingJump();
   else schedule();
  };
  root.addEventListener('scroll',onScroll,{passive:true});
  root.addEventListener('scrollend',endHeadingJump);
  root.addEventListener('wheel',endHeadingJump,{passive:true});
  root.addEventListener('pointerdown',endHeadingJump);
  schedule();
  return()=>{
   cancelAnimationFrame(frame);
   resize.disconnect();
   root.removeEventListener('scroll',onScroll);
   root.removeEventListener('scrollend',endHeadingJump);
   root.removeEventListener('wheel',endHeadingJump);
   root.removeEventListener('pointerdown',endHeadingJump);
   endHeadingJump();
  };
 },[doc?.id,doc?.content,editing,dark,endHeadingJump,holdHeadingJump]);
 useEffect(()=>{if(!jumpQ){setFindOpen(false);setFindQuery('');}},[docId,jumpQ]);
 useEffect(()=>{if(!jumpQ){if(jumped.current.startsWith('q:'))jumped.current='';return;}if(!doc||doc.id!==docId||editing)return;const key='q:'+docId+'|'+jumpQ;if(jumped.current===key)return;jumped.current=key;setFindOpen(true);setFindQuery(jumpQ);setFindIndex(0);},[jumpQ,doc,docId,editing]);
 useEffect(()=>{if(!jumpCommentId){if(jumped.current.startsWith('c:'))jumped.current='';return;}if(!doc||doc.id!==docId||editing)return;const key='c:'+docId+'|'+jumpCommentId;if(jumped.current===key)return;const c=comments.find(x=>x.id===jumpCommentId);if(!c)return;jumped.current=key;jumpComment(c);},[jumpCommentId,doc,docId,editing,comments]);
 useLayoutEffect(()=>{const root=editing?editorAreaRef.current?.querySelector('.preview'):readerRef.current;if(!root){setFindBlock(prev=>prev?'':prev);setFindCount(0);return;}const needle=findOpen?findQuery.trim():'';let el:Element|undefined;if(needle){const n=lowerText(needle);const blocks=Array.from(root.querySelectorAll('[data-block]')).filter(node=>lowerText(node.textContent||'').includes(n));setFindCount(blocks.length);if(blocks.length)el=blocks[((findIndex%blocks.length)+blocks.length)%blocks.length];}else setFindCount(0);if(!el&&jumpCommentId){const c=comments.find(x=>x.id===jumpCommentId);el=c?root.querySelector(`[data-block="${c.blockId}"]`)||Array.from(root.querySelectorAll('[data-block]')).find(node=>!!c.quote&&node.textContent?.includes(c.quote)):undefined;}const id=el instanceof HTMLElement?el.dataset.block||'':'';setFindBlock(prev=>prev===id?prev:id);if(!(el instanceof HTMLElement))return;const mark=needle?shownMode+editing+'q:'+needle+':'+findIndex:'c:'+jumpCommentId;if(scrolled.current===mark)return;scrolled.current=mark;if(editing){sync.locate(el);return}el.scrollIntoView({behavior:'smooth',block:'center'});},[findOpen,findQuery,findIndex,editing,shownMode,doc?.id,doc?.content,comments,findCount,jumpCommentId,activeComment]);
 const saveComment=async(c:Comment)=>{const content=editDraft.trim();if(!content)return;if(!await ask({title:t('dialogs.editComment.title'),body:t('dialogs.editComment.body'),ok:t('common.save')}))return;try{await api('/api/comments',{method:'PATCH',...payload({id:c.id,content})});setEditingComment(null);await updateComments();notify(t('toast.comment.updated'));}catch(e){notify((e as Error).message);}};
 const removeComment=async(c:Comment)=>{if(!await ask({title:t('dialogs.deleteComment.title'),body:t('dialogs.deleteComment.body'),ok:t('common.delete'),danger:true}))return;try{await api('/api/comments?id='+esc(c.id),{method:'DELETE'});await updateComments();}catch(e){notify((e as Error).message);}};
 const openHistory=()=>{if(doc&&!doc.artifact)setDialog('history');};
 const reorderList=<T,>(list:T[],from:T,to:T)=>{const next=[...list];const i=next.indexOf(from),j=next.indexOf(to);if(i<0||j<0||i===j)return list;next.splice(i,1);next.splice(j,0,from);return next;};
 const reorderPinned=(from:string,to:string)=>{const next=reorderList(settings.pinnedFolders,from,to);if(next===settings.pinnedFolders)return;updatePrefs({pinnedFolders:next});};
 const reorderHidden=(from:string,to:string)=>{const next=reorderList(settings.hiddenFolders,from,to);if(next===settings.hiddenFolders)return;updatePrefs({hiddenFolders:next});};
 const reorderSidebarSections=(from:SidebarSection,to:SidebarSection)=>{const cur=normalizeSidebarSections(settings.sidebarSectionOrder);const next=reorderList(cur,from,to);if(next===cur)return;updatePrefs({sidebarSectionOrder:next});};
 const treeItems=useMemo(()=>{
   const byParent=new Map<string,{folders:FolderType[];docs:DocInfo[]}>();
   const group=(parent:string)=>{
     let entries=byParent.get(parent);
     if(!entries){entries={folders:[],docs:[]};byParent.set(parent,entries);}
     return entries;
   };
   for(const folder of folders)group(folder.path.split('/').slice(0,-1).join('/')).folders.push(folder);
   for(const document of docs)group(document.category).docs.push(document);
   const ordered=new Map<string,string[]>();
   for(const [parent,entries] of byParent){
     const keys=[...orderBy(entries.folders,orders['folders:'+parent]).map(f=>'folder:'+f.path),
                 ...orderBy(entries.docs,orders['docs:'+parent]).map(d=>'doc:'+d.id)];
     const rank=new Map((orders['mixed:'+parent]??[]).map((key,i)=>[key,i]));
     ordered.set(parent,keys.sort((a,b)=>(rank.get(a)??keys.length)-(rank.get(b)??keys.length)));
   }
   return {ordered,folders:new Map(folders.map(f=>[f.path,f])),docs:new Map(docs.map(d=>[d.id,d]))};
 },[folders,docs,orders,orderBy]);
 const siblings=(parent:string)=>treeItems.ordered.get(parent)??[];
 const moveItem=async(parent:string,key:string,target:string,after:boolean)=>{
   const list=[...siblings(parent)];
   if(session?.readOnly||key===target||!list.includes(key)||!list.includes(target))return;
   list.splice(list.indexOf(key),1);
   list.splice(list.indexOf(target)+Number(after),0,key);
   try{await api('/api/order',{method:'PUT',...payload({parent,kind:'mixed',items:list})});setOrders(old=>({...old,['mixed:'+parent]:list}));}catch(e){notify(apiError(e));}
 };
 const pinId=(key:string)=>key.startsWith('folder:')?key.slice(7):key;
 const pinnedKeys=new Set(settings.pinnedFolders.map(id=>id.startsWith('doc:')?id:'folder:'+id));
 const normalRows=(parent:string)=>siblings(parent).filter(key=>!pinnedKeys.has(key));
 const moveActions=(key:string)=>{
   const parent=folderParent(key.slice(key.indexOf(':')+1)),pinned=pinnedKeys.has(key);
   const list=pinned?pinRows:normalRows(parent),index=list.indexOf(key);
   return [-1,1].map(step=>{
     const target=list[index+step];
     return <MenuItem key={step} disabled={session?.readOnly||index<0||!target} onSelect={()=>{
       if(pinned)reorderPinned(pinId(key),pinId(target));
       else void moveItem(parent,key,target,step>0);
       setMenu(null);setFileMenu(null);
     }}>{t(step<0?'tree.up':'tree.down')}</MenuItem>;
   });
 };
 const dragRow=(parent:string,key:string)=>{
   const pinned=pinnedKeys.has(key),type=pinned?'application/x-atlas-pin':'application/x-atlas-tree';
   return {
     draggable:!session?.readOnly,
     onDragStart:(e:React.DragEvent)=>{e.dataTransfer.setData(type,key);e.dataTransfer.effectAllowed='move';},
     onDragOver:(e:React.DragEvent<HTMLElement>)=>{
       if(!e.dataTransfer.types.includes(type))return;
       e.preventDefault();
       const r=e.currentTarget.getBoundingClientRect();
       e.currentTarget.dataset.drop=e.clientY>r.top+r.height/2?'after':'before';
     },
     onDragLeave:(e:React.DragEvent<HTMLElement>)=>{delete e.currentTarget.dataset.drop;},
     onDrop:(e:React.DragEvent<HTMLElement>)=>{
       e.preventDefault();
       const after=e.currentTarget.dataset.drop==='after',from=e.dataTransfer.getData(type);
       delete e.currentTarget.dataset.drop;
       if(!from||session?.readOnly)return;
       if(pinned)reorderPinned(pinId(from),pinId(key));
       else void moveItem(parent,from,key,after);
     }
   };
 };
 const handle=()=><span className="tree-grip" aria-hidden><GripVertical size={13}/></span>;
 const resize=(side:'left'|'right',evt:React.PointerEvent)=>{
  if(layout.overlayPanels)return;
  const begin=evt.clientX,old=side==='left'?settings.leftWidth:settings.rightWidth;
  const clampWidth=(raw:number)=>{
   const max=side==='left'?LAYOUT.leftMax:LAYOUT.rightMax;
   const min=side==='left'?LAYOUT.leftMin:LAYOUT.rightMin;
   const other=(side==='left'?rightVisible:leftVisible)?(side==='left'?settings.rightWidth:settings.leftWidth):0;
   const room=Math.max(min,window.innerWidth-other-LAYOUT.minMain-24);
   return Math.min(max,room,Math.max(min,raw));
  };
  const onMove=(e:PointerEvent)=>{const width=clampWidth(old+(side==='left'?e.clientX-begin:begin-e.clientX));setSettings(x=>({...x,[side==='left'?'leftWidth':'rightWidth']:width}));};
  const onEnd=(e:PointerEvent)=>{window.removeEventListener('pointermove',onMove);window.removeEventListener('pointerup',onEnd);const width=clampWidth(old+(side==='left'?e.clientX-begin:begin-e.clientX));updatePrefs(side==='left'?{leftWidth:width}:{rightWidth:width});};
  window.addEventListener('pointermove',onMove);window.addEventListener('pointerup',onEnd);
 };
 useEffect(()=>{km.publish(settings.keymap||{});},[km,settings.keymap]);
 useEffect(()=>{const ids=Object.keys(actions.current);const offs=ids.map(id=>km.register(id,()=>actions.current[id]?.()));return ()=>offs.forEach(off=>off());},[km]);
 useEffect(()=>{const offs:Array<()=>void>=[];if(findOpen)offs.push(km.pushLayer('find',30,()=>{setFindOpen(false);return true;}));if(search)offs.push(km.pushLayer('search',40,()=>{setSearch(null);return true;}));if(menu)offs.push(km.pushLayer('menu',45,()=>{setMenu(null);return true;}));if(dialog)offs.push(km.pushLayer('dialog',50,()=>{setDialog(null);return true;}));if(askState)offs.push(km.pushLayer('ask',100,()=>{answerAsk(false);return true;}));return ()=>offs.forEach(off=>off());},[km,findOpen,search,menu,dialog,askState]);
 const drawRow=(key:string,level:number):React.ReactNode=>{
   if(key.startsWith('folder:')){
     const f=treeItems.folders.get(key.slice(7));
     if(!f||hidden(f.path))return null;
     const isOpen=!collapsed.has(f.path);
     const parent=folderParent(f.path);
     return <div key={f.path}><div className={'folder-node '+(folderId===f.path?'selected':'')} style={{paddingLeft:`calc(${4+treeIndent(level)}px * var(--ui-scale))`}} {...dragRow(parent,'folder:'+f.path)} onContextMenu={e=>{e.preventDefault();setMenu({path:f.path,x:e.clientX,y:e.clientY});}}>{handle()}<UiButton className="arrow" aria-expanded={!!isOpen} aria-label={t(isOpen?'toc.toggle.collapse':'toc.toggle.expand')+' '+f.title} onClick={e=>{if(e.altKey)branch(f.path,!isOpen);else changeFolders([f.path],!isOpen);}}>{isOpen?<ChevronDown size={14}/>:<ChevronRight size={14}/>}</UiButton><Link draggable={false} href={'/folders/'+f.path} className="folder-label"><FolderMark imageId={f.imageId} icon={f.icon} size={17}/><Ellipsis text={f.title}/></Link><Tooltip content={t('workspace.tree.folderMenu')}><UiButton className="dots" aria-label={t('workspace.tree.folderMenu')} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();setMenu({path:f.path,x:r.left,y:r.bottom});}}><MoreHorizontal size={16}/></UiButton></Tooltip></div>{isOpen&&<div className="tree-children" style={{'--tree-indent':treeIndent(level)+4} as React.CSSProperties}>{normalRows(f.path).map(child=>drawRow(child,level+1))}</div>}</div>;
   }
   const d=treeItems.docs.get(key.slice(4));if(!d)return null;
   const open=(x:number,y:number)=>setFileMenu({id:d.id,x,y});
   return <div key={key} className={'tree-doc '+(docId===d.id?'selected':'')} style={{paddingLeft:`calc(${15+treeIndent(level)}px * var(--ui-scale))`}} {...dragRow(d.category,key)} onContextMenu={e=>{e.preventDefault();open(e.clientX,e.clientY);}}>
     {handle()}<Link draggable={false} href={'/docs/'+d.id}>{level===0&&<FileText size={16}/>}<Ellipsis text={d.title}/>{d.kind!=='md'&&<small>{d.kind.toUpperCase()}</small>}</Link>
     <UiButton className="dots" aria-label={t('workspace.contextMenu.label')+' '+d.title} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();open(r.left,r.bottom);}}><MoreHorizontal size={16}/></UiButton></div>;
 };
 const hiddenRows=settings.hiddenFolders.flatMap(id=>{const f=findFolder(id);return f?[f]:[];}),hiddenList=hiddenOpen;
 const pinRows=[...pinnedKeys].filter(key=>{
   if(key.startsWith('doc:')){
     const d=treeItems.docs.get(key.slice(4));
     return !!d;
   }
   const f=treeItems.folders.get(key.slice(7));
   return f&&!hidden(f.path);
 });
 const topicRows=normalRows('').filter(key=>{
   const f=treeItems.folders.get(key.slice(7));
   return key.startsWith('folder:')&&f&&!hidden(f.path);
 });
 const pinList=pinOpen,topicList=topicOpen;
 const folderParent=(p:string)=>p.split('/').slice(0,-1).join('/');const walkFolders=(parent:string):FolderType[]=>sortedFolders(folders.filter(f=>folderParent(f.path)===parent),parent).flatMap(f=>[f,...walkFolders(f.path)]);const dashboardFolders=walkFolders('').filter(f=>(!onlyPinned||settings.pinnedFolders.includes(f.path))&&lowerText(`${f.title} ${f.path}`).includes(lowerText(tableSearch)));
 const selectedFolder=findFolder(menu?.path||'');
 const folderTarget=()=>menu?.path||folderId||doc?.category||'';
 const commentKey=km.text('comment'),searchKey=km.text('search');
 km.setRuntime({dialog,search:!!search,menu:!!menu,resource:mediaPage||dialog==='media',editing,source:editing&&!textDoc&&(shownMode==='source'||shownMode==='split'),doc:!!doc&&!editing&&!mediaPage&&!dictionaryPage&&!secretsPage});
 actions.current={search:()=>folderSearch(null),keymap:()=>setDialog('keymap'),theme:()=>setDialog('appearance'),'panel.left':()=>toggleLibrary(),'panel.right':()=>toggleRightPanel(),home:()=>router.push('/workspace'),media:()=>router.push('/media'),export:()=>{void downloadBackup().then(key=>notify(t(key))).catch(e=>notify(apiError(e)));},import:()=>{setDialog('backup');setBackupPick(n=>n+1);},'topic.new':()=>beginFolder(),'doc.new':()=>beginDoc(folderTarget()),'folder.child':()=>{const id=folderTarget();if(id&&canAddChild(id))beginFolder(id);},'folder.edit':()=>{const id=folderTarget();if(id)beginFolder(id.split('/').slice(0,-1).join('/'),id);},'tree.expand':()=>allBranches(true),'tree.collapse':()=>allBranches(false),'branch.expand':()=>{const id=folderTarget();if(id)branch(id,true);},'branch.collapse':()=>{const id=folderTarget();if(id)branch(id,false);},'folder.pin':()=>{const id=folderTarget();if(id)pin(id);},'folder.hide':()=>{const id=folderTarget();if(id)hide(id);},'search.folder':()=>{const id=folderTarget();if(id)folderSearch(id);},'folder.delete':()=>{const id=folderTarget();if(id)void removeFolder(id);},find:()=>{setFindOpen(true);requestAnimationFrame(()=>findRef.current?.select());},'find.next':()=>setFindIndex(i=>i+1),'find.prev':()=>setFindIndex(i=>i-1),comment:()=>{if(!doc||editing)return;const sel=window.getSelection();if(!sel||sel.isCollapsed||!readerRef.current?.contains(sel.anchorNode))return;const quote=sel.toString().trim();if(!quote||quote.length>500)return;const node=sel.anchorNode,nodeElement=node?.nodeType===1?node as HTMLElement:node?.parentElement;const block=nodeElement?.closest('[data-block]') as HTMLElement|null;setAnchor({quote,blockId:block?.dataset.block||blockId(quote)});setComposerOpen(true);setMobileNav(false);setRightVisible(true);setRightTab('comments');requestAnimationFrame(()=>commentRef.current?.focus());},'doc.edit':()=>{if(doc&&!doc.artifact&&!session?.readOnly)setEditing(true);},history:()=>{openHistory();},'history.restore':()=>{historyRestoreRef.current?.();},'tab.comments':()=>chooseTab('comments'),'tab.toc':()=>chooseTab('toc'),'doc.delete':()=>{void removeDoc();},'comment.delete':()=>{const item=comments.find(c=>c.id===activeComment);if(item)void removeComment(item);},save:()=>{if(editing&&changed)void changeDoc();},'edit.close':()=>{void (async()=>{if(!doc||!editing)return;if(changed&&!await ask({title:t('dialogs.discardEdit.title'),body:t('dialogs.discardEdit.body'),ok:t('common.discardChanges'),danger:true}))return;setEditing(false);setSource(doc.raw||'');})();},'insert.asset':()=>{if(editing&&!textDoc)openMedia('insert');},'mode.visual':()=>{if(!textDoc)chooseMode('visual');},'mode.source':()=>{if(editing)chooseMode('source');},'mode.split':()=>{if(canSplit)chooseMode('split');},'mode.preview':()=>{if(editing)chooseMode(textDoc?'preview':'visual-split');}};
 (['paragraph','h1','h2','h3','h4','h5','h6','bold','italic','link','list','number','task','quote','code','table','mermaid','divider'] as Format[]).forEach(name=>{actions.current['format.'+name]=()=>editorRef.current?.format(name);});
 if(!sessionReady)return <WorkspaceLoading/>;
 const projectName=session?.displayName||'';
 const projectSwitcherLabel=projectName?t('libraries.switcher.open',{name:projectName}):t('libraries.actions.openProjects');
 return <div className="app-shell"><Suspense fallback={null}><QueryWatch onQuery={takeQuery}/></Suspense>
  <AppHeader
    lead={<>
      <UiButton className="mobile-menu icon" aria-label={t('workspace.toggleLibrary')} aria-expanded={layout.overlayPanels?mobileNav:leftVisible} onClick={toggleLibrary}><Menu size={20}/></UiButton>
      <AppBrand/>
      <Tooltip content={<>{projectSwitcherLabel}{session?.libraryRoot?<><br/>{session.libraryRoot}</>:null}</>}>
        <UiButton className="source-switcher" aria-label={projectSwitcherLabel} onClick={()=>{void openLibrariesPanel();}}>
          <Library size={16}/>
          {projectName?<>
            <span className="source-switcher-kind">{t('libraries.manage.title')}</span>
            <span className="source-switcher-sep" aria-hidden="true">·</span>
            <span className="source-switcher-name">{projectName}</span>
          </>:<span className="source-switcher-name">{t('libraries.actions.openProjects')}</span>}
        </UiButton>
      </Tooltip>
    </>}
    center={<UiButton className="top-search" aria-label={t('search.dialog.title')} onClick={()=>folderSearch(null)}><Search size={16}/><span className="top-search-label">{t('search.dialog.title')}</span>{searchKey&&<kbd>{searchKey}</kbd>}</UiButton>}
    trail={<>
      {!layout.headerCompact&&<HelpMenu dirty={workspaceDirty}/>}
      <LibraryTools includeChrome={layout.headerCompact} dirty={workspaceDirty} onAppearance={()=>setDialog('appearance')} onBackup={()=>setDialog('backup')} onStorage={()=>setDialog('storage')} onKeymap={()=>setDialog('keymap')}/>
    </>}
  />
  <div ref={workspaceBodyRef} className={'body-columns'+(layout.overlayPanels?' is-overlay':'')}>{leftVisible&&<aside className={'sidebar '+(mobileNav?'mobile-show':'')} style={layout.overlayPanels?undefined:{width:settings.leftWidth,flexBasis:settings.leftWidth}}><div className="nav-title"><div><UiButton aria-label={t('workspace.tree.tips')} aria-haspopup="dialog" onClick={()=>setDialog('treeTips')}><CircleHelp size={15}/></UiButton><CommandTip id="tree.expand" label={t('workspace.expandAll')}><UiButton aria-label={t('workspace.expandAll')} onClick={()=>allBranches(true)}><ChevronsUpDown size={16}/></UiButton></CommandTip><CommandTip id="tree.collapse" label={t('workspace.collapseAll')}><UiButton aria-label={t('workspace.collapseAll')} onClick={()=>allBranches(false)}><ChevronsDownUp size={16}/></UiButton></CommandTip><CommandTip id="topic.new" label={t('workspace.newTopic')}><UiButton aria-label={t('workspace.newTopic')} onClick={()=>beginFolder()}><Plus size={17}/></UiButton></CommandTip></div></div><div className="tree-scroll">{normalizeSidebarSections(settings.sidebarSectionOrder).map(section=>{
 const dragSection=(e:React.DragEvent,id:SidebarSection)=>{e.dataTransfer.setData('application/x-atlas-section',id);e.dataTransfer.effectAllowed='move';};
 const overSection=(e:React.DragEvent)=>{e.preventDefault();e.dataTransfer.dropEffect='move';};
 const dropSection=(e:React.DragEvent,id:SidebarSection)=>{e.preventDefault();const from=e.dataTransfer.getData('application/x-atlas-section') as SidebarSection;if(from&&from!==id)reorderSidebarSections(from,id);};
 if(section==='hidden'){
  if(!hiddenRows.length)return null;
  return <div key="hidden" className="aside-section"><UiButton type="button" className="aside-caption aside-toggle" draggable aria-expanded={hiddenList} onDragStart={e=>dragSection(e,'hidden')} onDragOver={overSection} onDrop={e=>dropSection(e,'hidden')} onClick={()=>{remember({hiddenOpen:!hiddenOpen});}}><EyeOff size={13}/> {t('workspace.sidebar.hidden')} · {hiddenRows.length}{hiddenList?<ChevronDown className="aside-chevron" size={13}/>:<ChevronRight className="aside-chevron" size={13}/>}</UiButton>{hiddenList&&hiddenRows.map(f=><div className="hidden-row" key={f.path} draggable onDragStart={e=>{e.dataTransfer.setData('application/x-atlas-hidden',f.path);e.dataTransfer.effectAllowed='move';}} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='move';}} onDrop={e=>{e.preventDefault();const from=e.dataTransfer.getData('application/x-atlas-hidden');if(from&&from!==f.path)reorderHidden(from,f.path);}}><Link className="pin-item" href={'/folders/'+f.path}><FolderMark imageId={f.imageId} icon={f.icon} size={17}/><Ellipsis text={f.title}/></Link><Tooltip content={t('workspace.sidebar.showOnSidebar')}><UiButton type="button" aria-label={t('workspace.sidebar.showOnSidebar')} onClick={()=>hide(f.path)}><Eye size={15}/></UiButton></Tooltip></div>)}</div>;
 }
 if(section==='pinned'){
  if(!pinRows.length)return null;
  return <div key="pinned" className="aside-section"><UiButton type="button" className="aside-caption aside-toggle" draggable aria-expanded={pinList} onDragStart={e=>dragSection(e,'pinned')} onDragOver={overSection} onDrop={e=>dropSection(e,'pinned')} onClick={()=>{remember({pinOpen:!pinOpen});}}><Pin size={13}/> {t('workspace.sidebar.pinned')} · {pinRows.length}{pinList?<ChevronDown className="aside-chevron" size={13}/>:<ChevronRight className="aside-chevron" size={13}/>}</UiButton>{pinList&&pinRows.map(key=>drawRow(key,0))}</div>;
 }
 return <div key="topics" className="aside-section"><div className="aside-caption" draggable onDragStart={e=>dragSection(e,'topics')} onDragOver={overSection} onDrop={e=>dropSection(e,'topics')}><UiButton type="button" className="aside-label" aria-expanded={topicList} onClick={()=>{remember({topicOpen:!topicList});}}>{t('workspace.sidebar.topics')} · {topicRows.length}{topicList?<ChevronDown className="aside-chevron" size={13}/>:<ChevronRight className="aside-chevron" size={13}/>}</UiButton><Tooltip content={t('search.allHint')}><UiButton aria-label={t('search.allHint')} aria-haspopup="dialog" onClick={()=>folderSearch(null)}><Search size={14}/></UiButton></Tooltip></div>{topicList&&<>{topicRows.map(key=>drawRow(key,0))}{!folders.length&&<div className="empty">{loaded?t('workspace.sidebar.emptyNoTopics'):t('workspace.sidebar.loading')}</div>}</>}</div>;
})}</div></aside>}{leftVisible&&<Tooltip content={t('workspace.resizePanel')}><div className="resizer" onPointerDown={e=>resize('left',e)}/></Tooltip>}
  <ErdWorkspace.Provider value={{docs,current:doc||undefined,readOnly:!!session?.readOnly,
    create:!doc||session?.readOnly||editing?undefined:async(title,raw)=>{
      const folder=doc.id.split('/').slice(0,-1).join('/');
      const next=await api<DocInfo>('/api/docs',{method:'POST',...payload({folder,title,kind:'dbml',raw})});
      await reload();
      router.push('/docs/'+next.id);
    },
  }}><SourceNavigation.Provider value={doc&&!session?.readOnly?{split:editing&&shownMode==='split',go:sync.go}:null}><main className="main"><div className="breadcrumbs"><CommandTip id="panel.left" label={leftVisible?t('workspace.toggleLibraryHide'):t('workspace.toggleLibraryShow')}><UiButton className="icon panel-left-toggle" aria-label={leftVisible?t('workspace.toggleLibraryHide'):t('workspace.toggleLibraryShow')} onClick={toggleLibrary}><PanelLeftClose size={17}/></UiButton></CommandTip><Ellipsis text={crumbTitle}/>{session?.readOnly&&<small>{t('folderProject.readOnly')}</small>}<div className="grow"/>{switching&&<span role="status">{t('workspace.doc.loading')}</span>}{doc&&!doc.artifact&&<><CommandTip id="history" label={t('workspace.doc.history')}><UiButton className="btn ghost" aria-label={t('workspace.doc.history')} onClick={openHistory}><History size={16}/><span className='btn-label'>{t('workspace.doc.history')}</span></UiButton></CommandTip>{editing?<><CommandTip id="edit.close" label={t('common.close')}><UiButton className="btn ghost" aria-label={t('common.close')} onClick={()=>void closeSource()}><X size={16}/><span className='btn-label'>{t('common.close')}</span></UiButton></CommandTip><Tooltip content={t('common.save')+' → '+t('common.close')}><UiButton id="save-button" className="btn primary" aria-label={t('common.save')} onClick={()=>void changeDoc(true)} disabled={!changed||saving}><Save size={15}/><span className='btn-label'>{t('common.save')}</span></UiButton></Tooltip></>:<><CommandTip id="doc.delete" label={t('common.delete')}><UiButton className="btn ghost" aria-label={t('common.delete')} onClick={()=>void removeDoc()}><Trash2 size={15}/><span className='btn-label'>{t('common.delete')}</span></UiButton></CommandTip><CommandTip id="doc.edit" label={t('common.edit')}><UiButton className="btn primary" aria-label={t('common.edit')} disabled={session?.readOnly} onClick={()=>setEditing(true)}><Pencil size={15}/><span className='btn-label'>{t('common.edit')}</span></UiButton></CommandTip></>}<CommandTip id="panel.right" label={rightVisible?t('workspace.toggleCommentsHide'):t('workspace.toggleCommentsShow')}><UiButton className="icon" aria-label={rightVisible?t('workspace.toggleCommentsHide'):t('workspace.toggleCommentsShow')} onClick={toggleRightPanel}><PanelRightClose size={17}/></UiButton></CommandTip></>}</div>
  {error&&<div className="error" role="alert">{error}<IconButton label={t('common.close')} size="sm" onClick={()=>setError('')}><X size={16}/></IconButton></div>}
  <SecretManager page={secretsPage}/>
  {secretsPage?null:mediaPage?<div className="scroll"><ResourceLibrary dark={dark} onChanged={()=>void reload()}/></div>
  :dictionaryPage?<div className="scroll"><Dictionary initialQuery={jumpQ} docs={docs} readOnly={!!session?.readOnly} search={q=>folderSearch(null,'docs',q)}/></div>
  :!docId&&!folderId?<div className="scroll"><div className="main-inner"><div className="dashboard-head"><div><small>{t('workspace.dashboard.eyebrow')}</small><h1>{t('workspace.library.titleLong')}</h1><p>{t('workspace.dashboard.blurb')}</p></div><CommandTip id="topic.new" label={t('workspace.dashboard.newTopic')}><UiButton className="btn primary" onClick={()=>beginFolder()}><FolderPlus size={16}/> {t('workspace.dashboard.newTopic')}</UiButton></CommandTip></div><div className="stats"><div><Folder/> {t('workspace.stats.topics')} <strong>{loaded?stats.topics:'—'}</strong></div><div><LayoutGrid/> {t('workspace.stats.folders')} <strong>{loaded?stats.folders:'—'}</strong></div><div><FileText/> {t('workspace.stats.docs')} <strong>{loaded?stats.docs:'—'}</strong></div><div><MessageSquare/> {t('workspace.stats.comments')} <strong>{loaded?stats.comments:'—'}</strong></div></div><h2>{t('workspace.dashboard.tableTitle')}</h2><div className="table-wrap"><div className="table-filters"><label><Search size={16}/><UiInput placeholder={t('workspace.dashboard.filterPlaceholder')} value={tableSearch} onChange={e=>setTableSearch(e.target.value)}/></label><UiButton className={onlyPinned?'active':''} onClick={()=>setOnlyPinned(v=>!v)}><Pin size={15}/> {t('workspace.dashboard.onlyPinned')}</UiButton></div><div className="table-scroll"><table><thead><tr><th>{t('workspace.dashboard.colName')}</th><th>{t('workspace.dashboard.colDepth')}</th><th>{t('workspace.dashboard.colDocCount')}</th><th>{t('workspace.dashboard.colPinShow')}</th></tr></thead><tbody>{dashboardFolders.map(f=><tr key={f.path}><td className="topic-name"><Link href={'/folders/'+f.path}><FolderMark imageId={f.imageId} icon={f.icon} size={16}/><span><strong>{f.title}</strong><small>{f.path}</small></span></Link></td><td className="topic-depth">{f.depth}</td><td className="topic-count">{docs.filter(d=>d.id.startsWith(f.path+'/')).length}</td><td className="topic-actions"><Tooltip content={settings.pinnedFolders.includes(f.path)?t('workspace.unpin'):t('workspace.pin')}><UiButton type="button" aria-label={settings.pinnedFolders.includes(f.path)?t('workspace.unpin'):t('workspace.pin')} onClick={()=>pin(f.path)}><Pin size={16} fill={settings.pinnedFolders.includes(f.path)?'currentColor':'none'}/></UiButton></Tooltip><Tooltip content={hidden(f.path)?t('workspace.sidebar.showOnSidebar'):t('workspace.hideFromSidebar')}><UiButton type="button" aria-label={hidden(f.path)?t('workspace.sidebar.showOnSidebar'):t('workspace.hideFromSidebar')} onClick={()=>hide(f.path)}>{hidden(f.path)?<EyeOff size={16}/>:<Eye size={16}/>}</UiButton></Tooltip></td></tr>)}</tbody></table>{!loaded?<div className="empty">{t('workspace.sidebar.loading')}</div>:!dashboardFolders.length&&<div className="empty">{t('workspace.dashboard.noFolders')}</div>}</div></div><h2>{t('workspace.dashboard.recent')}</h2>{[...docs].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,8).map(d=><Link className="list-doc" href={'/docs/'+d.id} key={d.id}><FileText size={17}/><span><strong>{d.title}</strong><Ellipsis as="small" text={d.category}/></span><span>{stamp(d.updatedAt)}</span><ArrowRight size={16}/></Link>)}</div></div>
  :folderId?<div className="scroll"><div className="main-inner"><div className="folder-hero"><FolderMark imageId={currentFolder?.imageId} icon={currentFolder?.icon} size={36}/><div><small>{t('workspace.folder.level',{depth:currentFolder?.depth||1})}</small><h1>{currentFolder?.title||folderId}</h1><p>{folderId}</p><CommandTip id="doc.new" label={t('workspace.folder.newDoc')}><UiButton className="btn primary" onClick={()=>beginDoc(folderId)}><FilePlus2 size={16}/> {t('workspace.folder.newDoc')}</UiButton></CommandTip>{canAddChild(folderId)&&<CommandTip id="folder.child" label={t('workspace.folder.child')}><UiButton className="btn ghost" onClick={()=>beginFolder(folderId)}><FolderPlus size={16}/> {t('workspace.folder.child')}</UiButton></CommandTip>}<CommandTip id="folder.edit" label={t('workspace.folder.edit')}><UiButton className="btn ghost" onClick={()=>beginFolder(folderId.split('/').slice(0,-1).join('/'),folderId)}><Pencil size={15}/> {t('workspace.folder.edit')}</UiButton></CommandTip><CommandTip id="folder.delete" label={t('workspace.folder.delete')}><UiButton className="btn ghost" onClick={()=>void removeFolder(folderId)}><Trash2 size={15}/> {t('workspace.folder.delete')}</UiButton></CommandTip></div></div><h2>{t('workspace.folder.subfolders')}</h2><div className="folder-cards">{sortedFolders(folders.filter(f=>f.path.startsWith(folderId+'/')&&f.depth===(currentFolder?.depth||0)+1),folderId).map(f=><Link className="folder-card" href={'/folders/'+f.path} key={f.path}><FolderMark imageId={f.imageId} icon={f.icon} size={28}/><strong>{f.title}</strong><small>{f.path}</small></Link>)}</div><h2>{t('workspace.folder.documents')}</h2>{sortedDocs(docs.filter(d=>d.category===folderId),folderId).map(d=><Link className="list-doc" href={'/docs/'+d.id} key={d.id}><FileText size={18}/><span><strong>{d.title}</strong><Ellipsis as="small" text={d.description}/></span><ArrowRight size={16}/></Link>)}</div></div>
  :!readerDoc?<div className="empty">{docPending||!loaded?t('workspace.doc.loading'):t('workspace.doc.notFound')}</div>
  :readerDoc.artifact?<div key={readerDoc.id} inert={switching} aria-busy={switching} className="scroll reader"><div className="reader-inner"><ArtifactViewer key={readerDoc.id} name={readerDoc.title} src={'/api/docs/'+readerDoc.id.split('/').map(encodeURIComponent).join('/')+'?bytes=1'} dark={dark}/></div></div>
  :editing&&doc?<div ref={editorAreaRef} className="scroll editor-scroll" onKeyDownCapture={e=>{
    if(!isSplit||textDoc||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='f'||e.altKey||e.shiftKey)return;
    e.preventDefault();e.stopPropagation();setFindOpen(true);requestAnimationFrame(()=>findRef.current?.select());
   }}><div className="editor-top"><div><small>{textDoc?kind.toUpperCase():t('editor.eyebrow.markdown')}</small><h1>{doc.title}</h1><p>{textDoc?doc.id:doc.id+(session?.folderMode?'':'.md')}</p></div><div className="editor-modes">
     <ToggleGroup className="mode-tabs" label={t('editor.mode.label')} value={textDoc?shownMode:mode} onValueChange={value=>chooseMode(value as EditorMode)}
       items={textDoc?[{value:'source',label:t('editor.mode.source')},
         ...(canSplit?[{value:'split',label:t('editor.mode.split')}]:[]),{value:'preview',label:t('editor.mode.view')}]:
         [{value:'source',label:t('editor.mode.source')},{value:'visual',label:t('editor.mode.visual')},
          {value:'split',label:t('editor.mode.splitSource')},{value:'visual-split',label:t('editor.mode.splitVisual')}]}/>
   </div></div>{!textDoc&&!isVisual&&!previewOnly&&<div className="format-bar"><HeadingSelect level={sourceHeading} disabled={shownMode==='preview'} onChange={level=>formatFile(level?`h${level}` as Format:'paragraph')}/>{(['bold','italic','link','list','number','task','quote','code','table','mermaid','divider'] as Format[]).map(f=><CommandTip key={f} id={'format.'+f} label={t('editor.format.'+f)}><UiButton type="button" onClick={()=>formatFile(f)}>{f}</UiButton></CommandTip>)}{insertTable}<CommandTip id="insert.asset" label={t('editor.insertAsset')}><UiButton type="button" aria-label={t('editor.insertAsset')} onClick={()=>openMedia('insert')}><ImagePlus size={17}/></UiButton></CommandTip></div>}{!textDoc&&(isSplit||previewOnly)&&findBar}<div className={'editor-grid'+(isVisual&&isSplit?' visual-split':'')}>
   {!previewOnly&&(isVisual?<div className="visual-pane"><VisualEditor docId={doc.id} dark={dark} insertTable={insertTable} apiRef={visualEditorRef} key={doc.id} content={ext(source).body} onChange={v=>setSource(ext(source).meta+v)} onImage={()=>openMedia('insert')} onImagePaste={beginPaste}/></div>:<div className="editor-box"><div className="editor-label"><span className="source-label">{textDoc?t('editor.label.source',{kind:kind.toUpperCase()}):t('editor.label.markdownSource')}</span>
    <div className="source-actions">
     <SecretButton insert={value=>editorRef.current?.insert(value)}/>
     {splitTools}
    </div>
   </div><SourceEditor onReady={sync.ready} onHeadingChange={setSourceHeading} key={kind} value={source} onChange={setSource} apiRef={editorRef} dark={dark} lang={sourceLang} onImagePaste={textDoc?undefined:beginPaste}/></div>)}
   {(isSplit||previewOnly)&&<div className="editor-box"><div className="editor-label">{textDoc?t('editor.label.preview'):t('editor.label.livePreview')}
     {isVisual&&isSplit&&<div className="source-actions">{splitTools}</div>}
   </div><div className="preview"><DraftPreview key={doc.id} source={source} split={isSplit} kind={kind} docId={docId} dark={dark} findBlock={findBlock}/></div></div>}
   </div></div>
  :<div key={readerDoc.id} inert={switching} aria-busy={switching} className="scroll reader" ref={readerRef}>{findBar}<div className="reader-inner"><div className="doc-meta"><span>{readerDoc.category}</span> · {t('workspace.doc.updated')} {stamp(readerDoc.updatedAt)}</div><h1>{readerDoc.title}</h1><p className="doc-lead">{readerDoc.description}</p><hr/>{readerDoc.kind!=='md'?<DocBody kind={readerDoc.kind} source={readerDoc.raw||''} docId={readerDoc.id} dark={dark}
    canEditDbmlPreview={readerDoc.kind==='dbml'&&!!doc&&!session?.readOnly}/>:<Markdown saveTable={session?.readOnly?undefined:saveTable} viewScope={session?.libraryId} content={readerDoc.content||''} docId={readerDoc.id} comments={doc?comments:[]} activeId={activeComment} onComment={selectComment} findBlock={findBlock} dark={dark}/>}<div className="related"><h2><Network size={17}/> {t('workspace.related.title')}</h2>{doc&&linkData&&([[t('workspace.related.backlinks'),linkData.incoming],[t('workspace.related.outgoing'),linkData.outgoing],[t('workspace.related.sameTopic'),linkData.related]] as [string,DocInfo[]][]).map(([title,items])=>items.length>0&&<section key={title}><h3>{title}</h3>{items.map(x=><Link key={x.id} href={'/docs/'+x.id}>{x.title} <ArrowRight size={13}/></Link>)}</section>)}</div></div></div>}</main></SourceNavigation.Provider></ErdWorkspace.Provider>
  {docId&&readerDoc&&rightVisible&&<><Tooltip content={t('workspace.resizePanel')}><div className="resizer" onPointerDown={e=>resize('right',e)}/></Tooltip><aside inert={switching} className="right-panel" style={layout.overlayPanels?undefined:{width:settings.rightWidth,flexBasis:settings.rightWidth}}><div className="right-tabs"><UiButton aria-label={t('comments.helpAria')} aria-haspopup="dialog" onClick={()=>setDialog('commentTips')}><CircleHelp size={15}/></UiButton><UiButton className="panel-close" aria-label={t('comments.closePanel')} onClick={toggleRightPanel}><X size={16}/></UiButton></div><Tabs actions={rightTab==='toc'?<TableOfContentsActions state={tocState}/>:undefined} className="ui-sidebar-tabs" label={t('comments.panel.label')} value={rightTab} onValueChange={v=>chooseTab(v as RightTab)} onReorder={reorderRightTabs} items={rightTabOrder.map(tab=>tab==='toc'?{value:'toc',label:t('comments.tab.toc'),content:<div className="toc-body"><TableOfContents headings={tocHeadings} state={tocState} activeId={activeHeading} onJump={jumpHeading}/></div>}:{value:'comments',label:<>{t('comments.tab.commentsCount',{count:comments.length})}</>,content:<div className="comments-body">{composerOpen?<>{anchor&&<div className="quote"><IconButton label={t('common.close')} size="sm" onClick={()=>setAnchor(null)}><X size={14}/></IconButton>“{anchor.quote}”</div>}<div className="comment-editor"><CommentField value={commentDraft} onChange={setCommentDraft} placeholder={t('comments.compose.placeholder')} onReady={api=>{commentRef.current=api}}/><div className="composer-actions"><UiButton className="btn primary" onClick={sendComment} disabled={!commentDraft.trim()}><Send size={15}/> {t('comments.compose.send')}</UiButton><UiButton className="btn ghost" onClick={()=>setComposerOpen(false)}>{t('common.close')}</UiButton></div></div></>:<UiButton type="button" className="btn ghost composer-toggle" onClick={()=>setComposerOpen(true)}><MessageSquare size={15}/> {t('comments.compose.open')}</UiButton>}{comments.map(c=><div tabIndex={0} onKeyDown={e=>{if(e.target===e.currentTarget&&e.key==='Enter')jumpComment(c)}} id={'thread-'+c.id} className={'thread '+(c.id===activeComment?'active':'')} key={c.id} onClick={()=>jumpComment(c)}><div className="thread-meta"><span className="who"><small>{stamp(c.createdAt)}</small></span>{editingComment===c.id?<span className="meta-actions" onClick={e=>e.stopPropagation()}><CommandTip id="comment.delete" label={t('common.delete')}><UiButton type="button" className="icon" aria-label={t('common.delete')} onClick={()=>void removeComment(c)}><Trash2 size={14}/></UiButton></CommandTip></span>:<Tooltip content={t('common.edit')}><UiButton type="button" aria-label={t('common.edit')} onClick={e=>{e.stopPropagation();setEditingComment(c.id);setEditDraft(c.content);}}><Pencil size={14}/></UiButton></Tooltip>}</div>{c.quote&&<blockquote>“{c.quote}”</blockquote>}{editingComment===c.id?<div className="thread-edit" onClick={e=>e.stopPropagation()}><CommentField key={c.id} value={editDraft} onChange={setEditDraft} label={t('comments.edit.label')}/><div className="thread-actions end" onClick={e=>e.stopPropagation()}><UiButton variant="ghost" size="sm" onClick={()=>setEditingComment(null)}>{t('common.cancel')}</UiButton><UiButton variant="primary" size="sm" onClick={()=>void saveComment(c)} disabled={!editDraft.trim()}><Save size={14}/> {t('common.save')}</UiButton></div></div>:<Markdown content={c.content} docId={docId} dark={dark}/>}</div>)}</div>})}/></aside></>}
 </div>
 {mobileNav&&<div className="mobile-mask" onClick={()=>setMobileNav(false)}/>}
 {doc&&rightVisible&&<div className="right-mask" onClick={()=>setRightVisible(false)}/>}
 {!editing&&<SelectionTools key={path} scope={workspaceBodyRef} reader={readerRef} lookup={q=>folderSearch(null,'terms',q)} comment={docId&&!session?.readOnly?()=>actions.current.comment():undefined}/>}
 {fileMenu&&<ContextMenu x={fileMenu.x} y={fileMenu.y} label={t('workspace.contextMenu.label')} onClose={()=>setFileMenu(null)}>
 <MenuItem disabled={session?.readOnly} onSelect={()=>{const d=docs.find(x=>x.id===fileMenu.id);if(d){setAlias(d.title);setRenameFile(d);}setFileMenu(null);}}>{t('tree.rename')}</MenuItem>
 <MenuItem onSelect={()=>{void navigator.clipboard.writeText(new URL('/docs/'+fileMenu.id,location.origin).href).catch(e=>notify(apiError(e)));setFileMenu(null);}}>{t('tree.copy')}</MenuItem>
 <MenuItem disabled={session?.readOnly} onSelect={()=>{pin('doc:'+fileMenu.id);setFileMenu(null);}}>{t(settings.pinnedFolders.includes('doc:'+fileMenu.id)?'workspace.unpin':'workspace.pin')}</MenuItem>
 {moveActions('doc:'+fileMenu.id)}</ContextMenu>}
 {renameFile&&<Dialog title={t('tree.rename')} busy={renameBusy} onOpenChange={v=>{if(!v&&!renameBusy)setRenameFile(null);}}><form className="modal" data-ui-block-shortcuts="" onSubmit={async e=>{e.preventDefault();if(renameBusy||!alias.trim())return;setRenameBusy(true);try{await api('/api/docs/'+renameFile.id,{method:'PATCH',...payload({title:alias})});if(doc?.id===renameFile.id)setDoc({...doc,title:alias.trim()});setRenameFile(null);await reload();}catch(err){notify(apiError(err));}finally{setRenameBusy(false);}}}><div className="modal-heading"><h2>{t('tree.rename')}</h2><IconButton label={t('common.close')} disabled={renameBusy} onClick={()=>setRenameFile(null)}><X size={18}/></IconButton></div><Field label={t('folder.field.title')}><UiInput autoFocus required maxLength={180} disabled={renameBusy} value={alias} placeholder={t('folder.field.titlePlaceholder')} onChange={e=>setAlias(e.target.value)}/></Field><div className="modal-actions"><UiButton variant="ghost" disabled={renameBusy} onClick={()=>setRenameFile(null)}>{t('common.cancel')}</UiButton><UiButton variant="primary" type="submit" disabled={renameBusy||!alias.trim()}>{t('common.save')}</UiButton></div></form></Dialog>}
 {menu&&<ContextMenu x={menu.x} y={menu.y} label={t('workspace.contextMenu.label')} onClose={()=>setMenu(null)}><strong>{selectedFolder?.title}</strong>{moveActions('folder:'+menu.path)}<MenuItem onSelect={()=>folderSearch(menu.path)}><Search size={16}/> {t('workspace.contextMenu.searchInFolder')} <CommandKeys id="search.folder"/></MenuItem><MenuItem onSelect={()=>{branch(menu.path,true);setMenu(null);}}><ChevronsUpDown size={16}/> {t('workspace.contextMenu.expandBranch')} <CommandKeys id="branch.expand"/></MenuItem><MenuItem onSelect={()=>{branch(menu.path,false);setMenu(null);}}><ChevronsDownUp size={16}/> {t('workspace.contextMenu.collapseBranch')} <CommandKeys id="branch.collapse"/></MenuItem><MenuItem onSelect={()=>{pin(menu.path);setMenu(null);}}><Pin size={16}/> {settings.pinnedFolders.includes(menu.path)?t('workspace.unpin'):t('workspace.pin')} <CommandKeys id="folder.pin"/></MenuItem><MenuItem onSelect={()=>{hide(menu.path);setMenu(null);}}><EyeOff size={16}/> {hidden(menu.path)?t('workspace.sidebar.showOnSidebar'):t('workspace.hideFromSidebar')} <CommandKeys id="folder.hide"/></MenuItem><hr/><MenuItem onSelect={()=>beginDoc(menu.path)}><FilePlus2 size={16}/> {t('workspace.contextMenu.newDoc')} <CommandKeys id="doc.new"/></MenuItem>{selectedFolder&&canAddChild(menu.path)&&<MenuItem onSelect={()=>beginFolder(menu.path)}><FolderPlus size={16}/> {t('workspace.folder.child')} <CommandKeys id="folder.child"/></MenuItem>}<MenuItem onSelect={()=>beginFolder(menu.path.split('/').slice(0,-1).join('/'),menu.path)}><Pencil size={16}/> {t('workspace.contextMenu.renameCover')} <CommandKeys id="folder.edit"/></MenuItem><MenuItem onSelect={()=>void removeFolder(menu.path)}><Trash2 size={16}/> {t('workspace.folder.delete')} <CommandKeys id="folder.delete"/></MenuItem></ContextMenu>}
 {toast&&<Toast key={toast} message={toast} onClose={()=>setToast('')}/> }
 {(dialog==='treeTips'||dialog==='commentTips')&&<Dialog title={t(dialog==='treeTips'?'workspace.tree.tips':'comments.helpAria')} closeOnOutside onOpenChange={open=>{if(!open)setDialog(null);}}>
   <div className="modal" data-ui-block-shortcuts="">
     <div className="modal-heading"><h2>{t(dialog==='treeTips'?'workspace.tree.tips':'comments.helpAria')}</h2><IconButton label={t('common.close')} onClick={()=>setDialog(null)}><X size={18}/></IconButton></div>
     {dialog==='treeTips'?<ul><li>{t('workspace.tree.expandBranch')}</li><li>{t('workspace.tree.dragReorder')}</li></ul>:<p>{t('comments.help')} {commentKey&&<kbd>{commentKey}</kbd>}</p>}
     <div className="modal-actions"><UiButton variant="primary" autoFocus onClick={()=>setDialog(null)}>{t('common.close')}</UiButton></div>
   </div>
 </Dialog>}
 {search&&<QuickResults initial={search} docs={docs} folders={folders} close={()=>setSearch(null)}/>}
 {dialog==='document'&&<Dialog busy={formBusy} title={t('doc.dialog.createTitle')}
   overlayClassName="new-document-overlay" onOpenChange={open=>{if(!open)void closeNewDoc();}}>
   <div className="modal new-document-modal" data-ui-block-shortcuts="">
     <div className="modal-heading">
       <h2>{t('doc.dialog.createTitle')}</h2>
       <IconButton label={t('common.close')} disabled={formBusy} onClick={()=>void closeNewDoc()}><X size={18}/></IconButton>
     </div>
     <div className="new-document-fields">
       <Field label={t('folder.field.title')}><UiInput autoFocus disabled={formBusy} value={newTitle}
         onChange={event=>setNewTitle(event.target.value)} placeholder={t('folder.field.titlePlaceholder')}/></Field>
       <Field label={t('doc.field.kind')}><Select label={t('doc.field.kind')} disabled={formBusy} value={newKind}
         onValueChange={value=>setNewKind(value as DocKind)} options={NEW_DOC_KINDS.map(value=>({value,label:t('doc.kind.'+value)}))}/></Field>
       <Field label={t('doc.field.folder')}><Select label={t('doc.field.folder')} disabled={formBusy} value={newParent}
         onValueChange={setNewParent} options={folders.map(folder=>({value:folder.path,label:'— '.repeat(folder.depth-1)+folder.title}))}/></Field>
     </div>
     <NewDocumentEditor kind={newKind} source={draftSource} dark={dark} busy={formBusy}
       onChange={raw=>setDrafts(previous=>({...previous,[newKind]:raw}))}/>
     <div className="modal-actions">
       <UiButton variant="ghost" disabled={formBusy} onClick={()=>void closeNewDoc()}>{t('common.cancel')}</UiButton>
       <UiButton variant="primary" disabled={formBusy||!newTitle.trim()} onClick={()=>void createDoc()}>
         {t('common.create')}
       </UiButton>
     </div>
   </div>
 </Dialog>}
 {dialog==='folder'&&<Dialog busy={formBusy} title={t('folder.dialog.title')} onOpenChange={v=>{if(!v)setDialog(null);}}>
   <div className="modal" data-ui-block-shortcuts="">
     <div className="modal-heading"><h2>{t(editFolder?'folder.dialog.edit':'folder.dialog.create')}</h2>
       <IconButton label={t('common.close')} disabled={formBusy} onClick={()=>setDialog(null)}><X size={18}/></IconButton></div>
     <label>{t('folder.field.title')}<UiInput autoFocus value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder={t('folder.field.titlePlaceholder')}/></label>
     <div className="cover-field"><span>{t('folder.cover.label')}</span>{cover&&<img src={mediaUrl(cover,peekAtlasSession()||session||{})} alt="cover"/>}<UiButton className="btn ghost" onClick={()=>openMedia('cover')}><ImagePlus size={16}/> {t('folder.cover.pick')}</UiButton>{cover&&<UiButton variant="ghost" onClick={()=>setCover(null)}>{t('folder.cover.remove')}</UiButton>}</div><IconPicker value={icon} query={iconQuery} onQuery={setIconQuery} onPick={setIcon}/>
     <div className="modal-actions"><UiButton className="btn ghost" disabled={formBusy} onClick={()=>setDialog(null)}>{t('common.cancel')}</UiButton><UiButton className="btn primary" disabled={formBusy||!newTitle.trim()} onClick={createFolder}>{t('common.save')}</UiButton></div>
   </div>
 </Dialog>}
 {dialog==='media'&&<Dialog initialFocus={resourcePickerRef} title={t('dialogs.pickResource.title')} onOpenChange={v=>{if(!v)setDialog(imagePurpose==='cover'?'folder':null);}}><div ref={resourcePickerRef} tabIndex={-1} className="resource-picker-shell"><ResourceLibrary dark={dark} purpose={imagePurpose} onPick={insertImage} onClose={()=>setDialog(imagePurpose==='cover'?'folder':null)} onChanged={()=>void reload()}/></div></Dialog>}
 {paste&&<Sheet title={t('editor.paste.sheetTitle')} onEscape={()=>pasteEditor.current?.requestCancel()} onOpenChange={v=>{if(!v)pasteEditor.current?.requestCancel();}}><div className="resource-detail resource-sketch-detail" role="dialog" aria-modal="true" aria-label={t('editor.paste.sheetTitle')}><div className="resource-detail-heading"><h2>{t('editor.paste.sheetTitle')}</h2><UiButton className="resource-icon" aria-label={t('common.close')} onClick={()=>pasteEditor.current?.requestCancel()}><X size={20}/></UiButton></div><ImageEditor ref={pasteEditor} src={paste.url} filename="anh-dan.png" gif={paste.gif} saveLabel={t('editor.paste.saveAndInsert')} keepName onCancel={closePaste} onSave={savePaste}/></div></Sheet>}
 {dialog==='history'&&doc&&<HistoryDialog doc={doc} dirty={changed} dark={dark} ask={ask} restoreRef={historyRestoreRef} onClose={()=>setDialog(null)} onNotify={notify} onRestored={async d=>{setDoc(d);setSource(d.raw||'');setEditing(false);await reload();}}/>}
 {dialog==='backup'&&<BackupDialog pickRequest={backupPick} onClose={()=>{setBackupPick(0);setDialog(null);}} onNotify={notify}/>}
 {dialog==='storage'&&<StorageDialog draft={workspaceDirty} onRestored={()=>void reload()} onClose={()=>setDialog(null)}/>}
 {dialog==='keymap'&&<KeymapDialog keymap={settings.keymap||{}} onClose={()=>setDialog(null)} onSave={map=>updatePrefs({keymap:map})}/>}
 {dialog==='appearance'&&<AppearanceDialog persistSettings={!session?.readOnly} onClose={()=>setDialog(null)}/>}
 {askState&&<ConfirmDialog title={askState.title} confirmLabel={askState.ok} danger={askState.danger} onCancel={()=>answerAsk(false)} onConfirm={()=>answerAsk(true)}><p>{askState.body}</p></ConfirmDialog>}
 {disconnected&&<div className="library-disconnected" role="alertdialog" aria-modal="true" aria-label={t('libraries.disconnected.title')}><div className="modal"><h2>{t('libraries.disconnected.title')}</h2><p>{t('libraries.disconnected.body')}</p>{draftKeep&&<><p>{t('libraries.disconnected.draft')}</p><UiTextarea readOnly value={draftKeep} rows={10}/><UiButton className="btn ghost" onClick={()=>{void navigator.clipboard.writeText(draftKeep);}}>{t('libraries.disconnected.copy')}</UiButton></>}<div className="modal-actions"><UiButton className="btn primary" onClick={()=>window.location.assign('/')}>{t('libraries.disconnected.reload')}</UiButton></div></div></div>}
 </div>;
}
