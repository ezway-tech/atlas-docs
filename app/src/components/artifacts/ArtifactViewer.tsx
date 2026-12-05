'use client';
import { useEffect, useRef, useState } from 'react';
import { viewerFor } from '@/lib/viewer-registry';
import { atlasFetch } from '@/lib/atlas-client';
import ExpandablePreview from '../ExpandablePreview';
import SourceEditor, { type EditorRef } from '../SourceEditor';
import { MediaPlayer } from '../ui/media-player';
import { Button } from '../ui/controls';
import { useLocale } from '../LocaleProvider';
import { loadPreview } from './load-preview';
export default function ArtifactViewer({
  name,
  src,
  source,
  dark = false,
}: {
  name: string;
  src?: string;
  source?: string;
  dark?: boolean;
}) {
  const { t } = useLocale(),
    ref = useRef<EditorRef | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [raw, setRaw] = useState<string | null>(null),
    [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<'source' | 'preview' | 'split'>('preview');
  const [data, setData] = useState<Awaited<ReturnType<typeof loadPreview>> | null>(null),
    [url, setUrl] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    let object = '';
    setRaw(null);
    setCopied(false);
    setError('');
    setData(null);
    setUrl('');
    setMode('preview');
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
      {viewerFor(name)?.text &&
        (['source', 'preview', 'split'] as const).map((m) => (
          <Button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>
            {t(
              m === 'source'
                ? 'editor.mode.source'
                : m === 'split'
                  ? 'editor.mode.split'
                  : 'editor.mode.preview',
            )}
          </Button>
        ))}
      {src && <Button onClick={copyEmbed}>{copied ? t('common.copied') : t('viewer.embed')}</Button>}
      {data &&
        mode !== 'source' &&
        ['bpmn', 'dot', 'drawio', 'excalidraw', 'mermaid', 'xmind'].includes(data.engine) && (
          <Button onClick={() => frame.current?.contentWindow?.postMessage({ action: 'exportSvg' }, '*')}>
            SVG
          </Button>
        )}
      <Button onClick={download}>{t('resources.menu.download')}</Button>
      {url && (data?.engine === 'pptx' || data?.engine === 'plantuml') && (
        <a href={url} download={name.replace(/\.[^.]+$/, '') + (data.engine === 'pptx' ? '.pdf' : '.svg')}>
          {data.engine === 'pptx' ? 'PDF' : 'SVG'}
        </a>
      )}
    </>
  );
  return (
    <ExpandablePreview title={name} actions={actions} pauseInline>
      {(expanded) => (
        <div
          className="artifact-content"
          style={{
            display: 'grid',
            gridTemplateColumns: mode === 'split' ? 'repeat(2,minmax(0,1fr))' : 'minmax(0,1fr)',
            gap: 8,
          }}
        >
          {error && <p role="alert">{error}</p>}
          {!data && !error && <p role="status">{t('workspace.doc.loading')}</p>}
          {raw !== null && mode !== 'preview' && (
            <SourceEditor
              apiRef={ref}
              readOnly
              dark={dark}
              value={raw}
              language={name.split('.').pop()}
              onChange={() => {}}
              height={expanded ? '78vh' : '52vh'}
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
            ) : data.engine === 'svg' || data.engine === 'plantuml' ? (
              <img src={url} alt={name} style={{ maxWidth: '100%' }} />
            ) : data.engine === 'pptx' ? (
              <iframe title={name} src={url} style={{ width: '100%', height: '70vh' }} />
            ) : (
              <iframe
                ref={frame}
                title={name}
                referrerPolicy="no-referrer"
                sandbox={data.engine === 'html' ? 'allow-scripts' : 'allow-scripts allow-downloads'}
                style={{ width: '100%', height: expanded ? '78vh' : '52vh', border: 0 }}
                srcDoc={data.frame}
                onLoad={(e) => {
                  if (data.engine === 'html' || e.currentTarget.dataset.sent) return;
                  e.currentTarget.dataset.sent = 'true';
                  e.currentTarget.contentWindow?.postMessage(
                    { name, text: data.text, bytes: data.bytes, assets: data.assets },
                    '*',
                  );
                }}
              />
            ))}
        </div>
      )}
    </ExpandablePreview>
  );
}
