'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { editor as Monaco } from 'monaco-editor';
import { MousePointer2 } from 'lucide-react';
import { useLayoutBand } from '@/lib/layout-breakpoints';
import { splitMarkdown } from '@/lib/headings';
import type { DocKind } from '@/lib/types';
import { buildHtmlDraftPreview, type HtmlSpan } from './artifacts/html-draft-preview';
import DocBody from './DocBody';
import PaneDivider from './PaneDivider';
import { useT } from './LocaleProvider';
import Markdown from './Markdown';
import SourceEditor, { type EditorRef } from './SourceEditor';
import { SourceNavigation,type SourceCursor } from './SourceNavigation';
import { useSourceSync } from './useSourceSync';
import { Button, Tabs } from './ui';

const minWidth = 24;
const maxWidth = 76;
const channel = 'atlas-html-draft';
const draftId = 'new-document';
const ignoreHeading = () => {};

export default function NewDocumentEditor({kind, source, onChange, dark, busy}: {
  kind: DocKind;
  source: string;
  onChange: (source: string) => void;
  dark: boolean;
  busy: boolean;
}) {
  const t = useT();
  const {isNarrow} = useLayoutBand();
  const html = kind === 'html';
  const markdown = kind === 'md';
  const [tab, setTab] = useState('source');
  const [width, setWidth] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [dbmlCursor,setDbmlCursor]=useState<SourceCursor|null>(null);
  const [editor, setEditor] = useState<Monaco.IStandaloneCodeEditor | null>(null);
  const [snapshot, setSnapshot] = useState({kind, source});
  const preview = snapshot.kind === kind ? snapshot.source : source;
  const apiRef = useRef<EditorRef | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const visual = useRef(null);
  const sourceRange = useRef<HtmlSpan | null>(null);
  const previewRange = useRef<HtmlSpan | null>(null);
  const livePreview = useMemo(() => html ? buildHtmlDraftPreview(preview) : undefined, [html, preview]);
  const mode = html ? 'idle' : isNarrow ? tab === 'source' ? 'source' : 'read' : 'split';
  const sync = useSourceSync(`${draftId}-${kind}`, preview, mode, [], reader, area, visual, ignoreHeading,
    () => setTab('source'), markdown);

  function post(message: {action: 'highlight'; span: HtmlSpan | null} | {action: 'inspect'; enabled: boolean}) {
    frame.current?.contentWindow?.postMessage({channel, ...message}, '*');
  }

  useEffect(() => {
    sourceRange.current = null;
    previewRange.current = null;
    post({action: 'highlight', span: null});
    const timer = setTimeout(() => setSnapshot({kind, source}), 250);
    return () => clearTimeout(timer);
  }, [kind, source]);

  useEffect(() => {
    post({action: 'inspect', enabled: inspect});
  }, [inspect]);

  useEffect(() => {
    if (!html) return;
    const model = editor?.getModel();
    const decoration = editor?.createDecorationsCollection();
    function show(span: HtmlSpan | null) {
      if (!model || !decoration || !editor) return;
      if (!span) {
        decoration.clear();
        return;
      }
      const start = model.getPositionAt(span.start);
      const end = model.getPositionAt(span.end);
      const range = {startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column};
      decoration.set([{range, options: {inlineClassName: 'html-source-highlight'}}]);
      editor.revealRangeInCenterIfOutsideViewport(range);
    }
    if (source === preview) show(previewRange.current);
    const selection = editor?.onDidChangeCursorSelection(({selection}) => {
      if (!model || source !== preview || model.getValue() !== preview) return;
      const span = selection.isEmpty() ? null : {
        start: model.getOffsetAt(selection.getStartPosition()),
        end: model.getOffsetAt(selection.getEndPosition()),
      };
      sourceRange.current = span;
      previewRange.current = null;
      decoration?.clear();
      post({action: 'highlight', span});
    });
    function receive(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow || source !== preview ||
          event.data?.channel !== channel || event.data.action !== 'select') return;
      const span = event.data.span;
      if (span !== null && (!span || !Number.isInteger(span.start) || !Number.isInteger(span.end) ||
          span.start < 0 || span.end <= span.start || span.end > preview.length)) return;
      previewRange.current = span;
      if (span) {
        sourceRange.current = null;
        post({action: 'highlight', span: null});
      }
      show(span);
    }
    window.addEventListener('message', receive);
    return () => {
      selection?.dispose();
      decoration?.clear();
      window.removeEventListener('message', receive);
    };
  }, [editor, html, preview, source]);

  const sourceLabel = t('editor.label.source', {kind: t('doc.kind.'+kind)});
  const previewLabel = t('editor.label.livePreview');
  const sourcePane = <div className="new-document-pane">
    {!isNarrow && <div className="editor-label">{sourceLabel}</div>}
    <div className="new-document-content"><SourceEditor key={kind} onCursor={kind==='dbml'?setDbmlCursor:undefined} value={source} onChange={onChange} apiRef={apiRef}
      onReady={instance => {
        if (!html) {
          sync.ready(instance);
          return;
        }
        setEditor(instance);
        instance.onDidDispose(() => setEditor(current => current === instance ? null : current));
      }} dark={dark} lang={markdown?'markdown':kind} height="100%" readOnly={busy}/></div>
  </div>;
  const previewPane = <div className="new-document-pane">
    {(!isNarrow || html) && <div className="editor-label new-document-preview-header">
      {!isNarrow && <span>{previewLabel}</span>}
      {html && <Button variant="ghost" size="sm" aria-pressed={inspect} onClick={() => setInspect(value => !value)}>
        <MousePointer2 size={15}/>{t('doc.html.inspect')}
      </Button>}
    </div>}
    {html ? <iframe className="new-document-content html-draft-content" ref={frame} title={previewLabel} sandbox="allow-scripts" srcDoc={livePreview}
      onLoad={() => {
        post({action: 'inspect', enabled: inspect});
        post({action: 'highlight', span: source === preview ? sourceRange.current : null});
      }}/> : <div ref={reader} className="preview new-document-content new-document-rendered" aria-label={previewLabel}>
      <SourceNavigation.Provider value={{split: !isNarrow, cursor:kind==='dbml'?dbmlCursor:null,
        go:kind==='dbml'&&!isNarrow?(line,column)=>apiRef.current?.revealLine(line,column):sync.go}}>
        {markdown ? <Markdown docId={draftId} content={splitMarkdown(preview).body} dark={dark}/> :
          <DocBody key={kind} kind={kind} source={preview} dark={dark} compact/>}
      </SourceNavigation.Provider>
    </div>}
  </div>;

  if (isNarrow) return <Tabs className="new-document-tabs" label={t('editor.mode.label')} value={tab} onValueChange={setTab}
    items={[{value: 'source', label: t('editor.mode.source'), content: sourcePane},
      {value: 'preview', label: t('editor.mode.preview'), content: previewPane}]}/>;

  return <div ref={area} className="new-document-split" data-dragging={dragging} style={{gridTemplateColumns: `minmax(0, ${width}fr) auto minmax(0, ${100 - width}fr)`}}>
    {sourcePane}
    <PaneDivider area={area} width={width} resize={setWidth} onDrag={setDragging} className="new-document-resizer" min={minWidth} max={maxWidth}/>
    {previewPane}
  </div>;
}
