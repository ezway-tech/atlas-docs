'use client';
import { useEffect, useRef, useState } from 'react';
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
import { loadPreview } from './load-preview';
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
}: {
  name: string;
  src?: string;
  source?: string;
  dark?: boolean;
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
  const [mode, setMode] = useState<'source' | 'preview' | 'split'>('preview');
  const [data, setData] = useState<Awaited<ReturnType<typeof loadPreview>> | null>(null),
    [url, setUrl] = useState(''),
    [error, setError] = useState('');
  const [viewerControls, setViewerControls] = useState<ViewerControls | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    let object = '';
    setRaw(null);
    setCopied(false);
    setError('');
    setData(null);
    setUrl('');
    setMode('preview');
    setViewerControls(null);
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
  }, [name, src, source]);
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
      if (event.data?.action === 'controls') {
        setViewerControls({
          select: event.data.select || null,
          nav: event.data.nav || null,
          actions: Array.isArray(event.data.actions) ? event.data.actions : null,
        });
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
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
  const actions = (
    <>
      {viewerFor(name)?.text && (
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
      )}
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
  return (
    <ExpandablePreview title={name} actions={actions} pauseInline>
      {(expanded) => (
        <div className="artifact-body">
          {mode !== 'source' && (viewerControls?.select || viewerControls?.nav || viewerControls?.actions?.length) && (
            <div className="artifact-subbar">
              {viewerControls.nav && (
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
              {viewerControls.select && (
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
              {viewerControls.nav && (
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
              {viewerControls.actions?.length ? (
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
                height={expanded ? '100%' : '52vh'}
              />
            )}
            {data &&
              mode !== 'source' &&
              (data.engine === 'media' ? (
                <MediaPlayer
                  kind={data.original.type.startsWith('video') ? 'video' : 'audio'}
                  src={url}
                  label={name}
                />
              ) : data.engine === 'svg' ? (
                <div className="artifact-svg-stage paper-surface">
                  <img src={url} alt={name} />
                </div>
              ) : (
                <iframe
                  ref={frame}
                  title={name}
                  referrerPolicy="no-referrer"
                  sandbox={data.engine === 'html' ? 'allow-scripts' : 'allow-scripts allow-downloads'}
                  style={{ width: '100%', height: expanded ? '100%' : '52vh', border: 0 }}
                  srcDoc={data.frame}
                  onLoad={(e) => {
                    if (data.engine === 'html' || e.currentTarget.dataset.sent) return;
                    e.currentTarget.dataset.sent = 'true';
                    e.currentTarget.contentWindow?.postMessage(
                      { name, text: data.text, bytes: data.bytes, assets: data.assets, dark: effectiveDark, theme: themeTokens },
                      '*',
                    );
                  }}
                />
              ))}
          </div>
        </div>
      )}
    </ExpandablePreview>
  );
}
