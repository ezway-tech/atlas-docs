'use client';
import SheetTable from './SheetTable';
import {openSecrets} from '../SecretManager';
import TableChart from '../TableChart';
import {readData} from '@/lib/table-chart';
import {useHasView,useViewState} from '../ViewMemory';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Download } from 'lucide-react';
import { viewerFor } from '@/lib/viewer-registry';
import { PALETTE_MAP } from '@/lib/ui-appearance-tokens';
import { useUiAppearance } from '@/lib/ui-theme';
import { atlasFetch } from '@/lib/atlas-client';
import ExpandablePreview from '../ExpandablePreview';
import SourceEditor, { type EditorRef } from '../SourceEditor';
import { MediaPlayer } from '../ui/media-player';
import { Button, IconButton } from '../ui/controls';
import { Select } from '../ui/select';
import { Tooltip } from '../Tooltip';
import { useLocale } from '../LocaleProvider';
import { PreviewZoomStage, useFrameMousePan, usePreviewZoom, type PreviewZoomHandle } from '../PreviewZoom';
import { loadPreview } from './load-preview';

const BUILTIN_ZOOM_ENGINES = new Set([
  'mermaid',
  'dot',
  'plantuml',
  'excalidraw',
  'xmind',
  'bpmn',
  'drawio',
  'docx',
  'geo',
  'model',
]);
type ViewerAction = { id: string; label: string; pressed?: boolean };
type ViewerControls = {
  select?: { label: string; value: string; options: { value: string; label: string }[] } | null;
  nav?: { prevDisabled: boolean; nextDisabled: boolean; status: string } | null;
  actions?: ViewerAction[] | null;
};
export default function ArtifactViewer({
  name,
  src,
  source,
  dark,
  inlineResizable,
}: {
  name: string;
  src?: string;
  source?: string;
  dark?: boolean;
  inlineResizable?: boolean;
}) {
  const { t } = useLocale(),
    ref = useRef<EditorRef | null>(null);
  const { isDark: uiDark, palette } = useUiAppearance();
  const effectiveDark = dark ?? uiDark;
  const effectivePalette =
    dark !== undefined && dark !== uiDark
      ? PALETTE_MAP[dark ? 'atlas-navy' : 'atlas-light']
      : palette;
  const themeTokens = effectivePalette.tokens;
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [raw, setRaw] = useState<string | null>(null),
    [copied, setCopied] = useState(false);
  const [mode, setMode] = useViewState<'source' | 'preview' | 'split'>('artifactMode','preview');
  const [data, setData] = useState<Awaited<ReturnType<typeof loadPreview>> | null>(null),
    [url, setUrl] = useState(''),
    [error, setError] = useState('');
  const [viewerControls, setViewerControls] = useState<ViewerControls | null>(null);
  const [builtinZoom, setBuiltinZoom] = useState({ scale: 1, min: 0.1, max: 5 });
  const tracked=useHasView();
  const [frameScale,saveFrameScale]=useViewState<number|null>('frameScale',null);
  const [sheetView,saveSheet]=useViewState<{sheet:string;filter:string;sort?:string;dir?:string}|null>('sheetView',null);
  const [sheetRevision,refreshSheet]=useState(0);
  const stageZoom = usePreviewZoom();
  const { setScale: setStageScale, setPanMode: setStagePan } = stageZoom;
  useEffect(() => {
    const abort = new AbortController();
    let object = '';
    setRaw(null);
    setCopied(false);
    setError('');
    setData(null);
    setUrl('');
    if(!tracked)setMode('preview');
    setViewerControls(null);
    setBuiltinZoom({ scale: 1, min: 0.1, max: 5 });
    if(!tracked)setStageScale(1);
    setStagePan(false);
    loadPreview(name, src, source, abort.signal, (text) => {
      if (!abort.signal.aborted) setRaw(text);
    })
      .then((result) => {
        if (abort.signal.aborted) return;
        if (result.output) {
          object = URL.createObjectURL(result.output);
          setUrl(object);
        }
        setData(result);
      })
      .catch((err) => {
        if (!abort.signal.aborted) setError(err.message);
      });
    return () => {
      abort.abort();
      if (object) URL.revokeObjectURL(object);
    };
  }, [name, src, source,sheetRevision]);
  useEffect(() => {
    if (frame.current?.dataset.sent) {
      frame.current.contentWindow?.postMessage(
        { action: 'theme', dark: effectiveDark, theme: themeTokens },
        '*',
      );
    }
  }, [effectiveDark, themeTokens]);
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow) return;
      const el=frame.current;
      if(!el||!event.source)return;
      const ref=event.data?.atlasSecret;
      if(data?.engine==='html'&&typeof ref==='string'&&/^[\w-]{1,80}$/.test(ref)){
        openSecrets({reference:ref});return;
      }
      if(event.data?.action==='sheetView'&&data?.engine==='sheets'&&tracked){
        const {sheet,filter,sort,dir}=event.data;
        if(typeof sheet==='string'&&typeof filter==='string'&&(!sort||typeof sort==='string')){
          saveSheet({sheet,filter,sort,dir:dir==='desc'?'desc':'asc'});
        }
      }else if (event.data?.action === 'controls') {
        setViewerControls({
          select: event.data.select || null,
          nav: event.data.nav || null,
          actions: Array.isArray(event.data.actions) ? event.data.actions : null,
        });
      } else if (event.data?.action === 'zoomState') {
        const scale = Number(event.data.scale || 1);
        const min = Number(event.data.min || 0.1);
        const max = Number(event.data.max || 5);
        if(tracked&&data&&BUILTIN_ZOOM_ENGINES.has(data.engine)&&Number.isFinite(scale)&&scale>0){
          if(!el.dataset.zoomReady){
            el.dataset.zoomReady='true';
            if(frameScale!==null)el.contentWindow?.postMessage({action:'restoreZoom',scale:Math.min(max,Math.max(min,frameScale))},'*');
            else saveFrameScale(scale);
          }else saveFrameScale(scale);
        }
        setBuiltinZoom({ scale, min, max });
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [tracked,data,frameScale,saveFrameScale,saveSheet]);
  async function download() {
    try {
      let blob = data?.original;
      if (!blob && src) {
        const response = await atlasFetch(src);
        if (!response.ok) throw Error(response.statusText);
        blob = await response.blob();
      }
      if (!blob && source !== undefined) blob = new Blob([source]);
      if (!blob) return;
      const link = document.createElement('a');
      link.download = name;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function copyEmbed() {
    if (!src) return;
    const ref = src.split('?')[0];
    const markup = ['```artifact', JSON.stringify({ name, src: ref }), '```'].join('\n');
    try {
      await navigator.clipboard.writeText(markup);
      setCopied(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const modeControls = viewerFor(name)?.text ? (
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
  ) : null;
  const [smart,toggleSmart]=useState(false);
  const [chart,setChart]=useViewState('showChart',false);
  const table=useMemo(()=>data&&['sheets','tree'].includes(data.engine)?readData(name,data.text):null,[data,name]);
  const showChart=chart&&table&&mode!=='source';
  const actions = (
    <>
      {data?.engine==='sheets'&&src&&<Button className="preview-action-btn" onClick={()=>toggleSmart(true)}>Smart Table</Button>}
      {table&&mode!=='source'&&<Button className="preview-action-btn" aria-pressed={chart} onClick={()=>setChart(!chart)}>{t('chart.title')}</Button>}
      {data &&
        mode !== 'source' &&
        ['bpmn', 'dot', 'drawio', 'excalidraw', 'mermaid', 'plantuml', 'xmind'].includes(data.engine) && (
          <>
            <Button
              className="preview-action-btn"
              onClick={() => frame.current?.contentWindow?.postMessage({ action: 'exportSvg', name }, '*')}
            >
              SVG
            </Button>
            <Button
              className="preview-action-btn"
              onClick={() => frame.current?.contentWindow?.postMessage({ action: 'exportPng', name }, '*')}
            >
              PNG
            </Button>
          </>
        )}
      {src && (
        <Tooltip content={copied ? t('common.copied') : t('viewer.embed')}>
          <IconButton
            label={copied ? t('common.copied') : t('viewer.embed')}
            className="preview-icon-btn"
            onClick={copyEmbed}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </IconButton>
        </Tooltip>
      )}
      <Tooltip content={t('resources.menu.download')}>
        <IconButton label={t('resources.menu.download')} className="preview-icon-btn" onClick={download}>
          <Download size={16} />
        </IconButton>
      </Tooltip>
    </>
  );
  const isBuiltinZoom = Boolean(data && BUILTIN_ZOOM_ENGINES.has(data.engine));
  useFrameMousePan(isBuiltinZoom ? frame : undefined);
  const builtinZoomHandle = useMemo<PreviewZoomHandle>(
    () => ({
      scale: builtinZoom.scale,
      min: builtinZoom.min,
      max: builtinZoom.max,
      onZoomOut: () => frame.current?.contentWindow?.postMessage({ action: 'zoomOut' }, '*'),
      onZoomIn: () => frame.current?.contentWindow?.postMessage({ action: 'zoomIn' }, '*'),
      onReset: () => frame.current?.contentWindow?.postMessage({ action: 'zoomReset' }, '*'),
    }),
    [builtinZoom],
  );
  const zoomHandle = mode !== 'source' && data ? (isBuiltinZoom ? builtinZoomHandle : stageZoom.handle) : undefined;
  const showSubbar =
    !showChart && mode !== 'source' && Boolean(viewerControls?.select || viewerControls?.nav || viewerControls?.actions?.length);
  const renderIframe = (fullHeight = false) => (
    <iframe
      ref={frame}
      title={name}
      referrerPolicy="no-referrer"
      sandbox={data?.engine === 'html' ? 'allow-scripts' : 'allow-scripts allow-downloads'}
      style={{
        width: '100%',
        height: fullHeight ? '100%' : 'var(--inline-preview-height, 52vh)',
        border: 0,
        display: 'block',
      }}
      srcDoc={data?.frame}
      onLoad={(e) => {
        if (data?.engine === 'html' || e.currentTarget.dataset.sent || !data) return;
        e.currentTarget.dataset.sent = 'true';
        e.currentTarget.contentWindow?.postMessage(
          { name, text: data.text, bytes: data.bytes, assets: data.assets, sheetView:data.engine==='sheets'?sheetView:undefined, dark: effectiveDark, theme: themeTokens },
          '*',
        );
      }}
    />
  );
  return (
    smart&&src&&data?.engine==='sheets'?<SheetTable key={src} name={name} src={src} close={()=>{toggleSmart(false);refreshSheet(n=>n+1)}}/>:<ExpandablePreview title={name} center={modeControls} actions={actions} zoom={zoomHandle} inlineResizable={inlineResizable} pauseInline>
      {(expanded) => (
        <div className="artifact-body">
          {showSubbar && (
            <div className="artifact-subbar">
              {viewerControls?.nav && (
                <Tooltip content={t('editor.find.prev')}>
                  <IconButton
                    label={t('editor.find.prev')}
                    size="sm"
                    disabled={viewerControls.nav.prevDisabled}
                    onClick={() => frame.current?.contentWindow?.postMessage({ action: 'nav', delta: -1 }, '*')}
                  >
                    <ChevronLeft size={16} />
                  </IconButton>
                </Tooltip>
              )}
              {viewerControls?.select && (
                <Select
                  label={viewerControls.select.label}
                  value={viewerControls.select.value}
                  options={viewerControls.select.options}
                  onValueChange={(value) => {
                    setViewerControls((prev) =>
                      prev?.select ? { ...prev, select: { ...prev.select, value } } : prev,
                    );
                    frame.current?.contentWindow?.postMessage({ action: 'select', value }, '*');
                  }}
                />
              )}
              {viewerControls?.nav && (
                <>
                  <Tooltip content={t('editor.find.next')}>
                    <IconButton
                      label={t('editor.find.next')}
                      size="sm"
                      disabled={viewerControls.nav.nextDisabled}
                      onClick={() => frame.current?.contentWindow?.postMessage({ action: 'nav', delta: 1 }, '*')}
                    >
                      <ChevronRight size={16} />
                    </IconButton>
                  </Tooltip>
                  <span className="artifact-subbar-status">{viewerControls.nav.status}</span>
                </>
              )}
              {viewerControls?.actions?.length ? (
                <div className="artifact-subbar-actions">
                  {viewerControls.actions.map((act) => (
                    <Button
                      key={act.id}
                      variant={act.pressed ? 'primary' : 'ghost'}
                      size="sm"
                      aria-pressed={act.pressed !== undefined ? act.pressed : undefined}
                      onClick={() =>
                        frame.current?.contentWindow?.postMessage({ action: 'subbarAction', id: act.id }, '*')
                      }
                    >
                      {act.label}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          )}
          <div className={mode === 'split' ? 'artifact-content is-split' : 'artifact-content'}>
            {error && <p role="alert">{error}</p>}
            {!data && !error && <p role="status">{t('workspace.doc.loading')}</p>}
            {raw !== null && mode !== 'preview' && (
              <SourceEditor
                apiRef={ref}
                readOnly
                dark={effectiveDark}
                value={raw}
                language={name.split('.').pop()}
                onChange={() => {}}
                height={expanded ? '100%' : 'var(--inline-preview-height, 52vh)'}
              />
            )}
            {data &&
              mode !== 'source' &&
              (showChart&&table ? <div><TableChart table={table} zoom={stageZoom}/></div> : data.engine === 'media' ? (
                <PreviewZoomStage
                  mode="content"
                  scale={stageZoom.scale}
                  panMode={stageZoom.panMode}
                  onScaleChange={stageZoom.setScale}
                >
                  <MediaPlayer
                    kind={data.original.type.startsWith('video') ? 'video' : 'audio'}
                    src={url}
                    label={name}
                  />
                </PreviewZoomStage>
              ) : data.engine === 'svg' ? (
                <PreviewZoomStage
                  mode="content"
                  scale={stageZoom.scale}
                  panMode={stageZoom.panMode}
                  onScaleChange={stageZoom.setScale}
                >
                  <div className="artifact-svg-stage paper-surface">
                    <img src={url} alt={name} />
                  </div>
                </PreviewZoomStage>
              ) : isBuiltinZoom ? (
                renderIframe(expanded)
              ) : (
                <PreviewZoomStage
                  mode="iframe"
                  viewportClassName="artifact-iframe-viewport"
                  iframeRef={frame}
                  scale={stageZoom.scale}
                  panMode={stageZoom.panMode}
                  onScaleChange={stageZoom.setScale}
                >
                  {renderIframe(true)}
                </PreviewZoomStage>
              ))}
          </div>
        </div>
      )}
    </ExpandablePreview>
  );
}
