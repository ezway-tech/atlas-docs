'use client';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { editor } from 'monaco-editor';
import { splitMarkdown, visualRanges, type Heading } from '@/lib/headings';
import { closestBlock, lineOf, type SourceLocation } from './SourceNavigation';
import type { VisualEditorRef } from './VisualEditor';

type Ed = editor.IStandaloneCodeEditor;
type Pane = RefObject<HTMLDivElement | null>;
const pref = 'atlas-sync-scroll';
const interactive =
  'a,button,input,textarea,select,label,[role=button],[contenteditable=true],.swagger-ui,.sql-canvas,.diagram,.monaco-editor';
function interpolate(points: number[][], value: number, axis: number) {
  let a = points[0];
  for (const b of points.slice(1)) {
    if (b[axis] >= value)
      return a[1 - axis] + (b[1 - axis] - a[1 - axis]) * Math.max(0, (value - a[axis]) / (b[axis] - a[axis]));
    a = b;
  }
  return a[1 - axis];
}

export function useSourceSync(
  docId: string,
  raw: string,
  mode: string,
  headings: Heading[],
  reader: Pane,
  area: Pane,
  visual: RefObject<VisualEditorRef | null>,
  active: (id: string) => void,
  open: () => void,
  markdown: boolean,
) {
  const [enabled, setEnabled] = useState(true);
  const [editor, setEditor] = useState<Ed | null>(null);
  const last = useRef<SourceLocation | null>(null);
  const writing = useRef(false);
  const revision = useRef(0);
  const pending = useRef(false);
  const ignored = useRef({ source: -1, preview: -1 });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clear = useRef(() => {});
  const offset = markdown ? splitMarkdown(raw).meta.split('\n').length - 1 : 0;
  const split = mode === 'split';
  const visualSplit = mode === 'visual-split';
  const visualPane = () => visualSplit ? area.current?.querySelector<HTMLElement>('.tiptap-content') : null;
  const root = () =>
    mode === 'read' ? reader.current : area.current?.querySelector<HTMLElement>('.preview');
  const source = () => ((mode === 'source' || split) && editor?.getModel() ? editor : null);
  useEffect(() => {
    try {
      setEnabled(localStorage.getItem(pref) !== 'off');
    } catch {}
  }, []);
  function toggle() {
    setEnabled(!enabled);
    try {
      localStorage.setItem(pref, enabled ? 'off' : 'on');
    } catch {}
  }
  function remember(line: number, column = 1, el?: HTMLElement) {
    last.current = {
      docId,
      line,
      column,
      endLine: el ? Number(el.dataset.sourceEnd || lineOf(el)) + offset : line,
      block: el?.dataset.block,
    };
    if (mode !== 'read' && headings.length)
      active(headings.findLast((h) => h.line <= line)?.id || headings[0].id);
  }
  function move(line: number, column = 1, focus = false, from = '') {
    revision.current++;
    const ed = source(),
      pane = root();
    const hit = pane && closestBlock(pane, line - offset);
    remember(line, column, hit || undefined);
    if (visualSplit && from !== 'source') {
      const index = visualRanges(raw).findLastIndex(range => range.line <= line);
      visual.current?.jumpToBlock(Math.max(0, index));
      ignored.current.source = visualPane()?.scrollTop ?? -1;
    }
    clearTimeout(timer.current);
    clear.current();
    if (hit && pane) {
      if (from !== 'preview') {
        if (hit.matches('tr,td')) hit.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        pane.scrollTop +=
          hit.getBoundingClientRect().top -
          pane.getBoundingClientRect().top -
          Math.min(pane.clientHeight * 0.35, Math.max(0, (pane.clientHeight - hit.offsetHeight) / 2));
        ignored.current.preview = pane.scrollTop;
      }
      hit.classList.add('sync-hit');
    }
    const model = ed?.getModel();
    let ids: string[] = [];
    if (ed && model) {
      const pos = model.validatePosition({ lineNumber: line, column });
      if (from !== 'source') {
        writing.current = true;
        ed.setPosition(pos);
        ed.revealLineInCenter(pos.lineNumber, 1);
        ignored.current.source = ed.getScrollTop();
        if (focus) {
          ed.focus();
          ed.getDomNode()?.scrollIntoView({ block: 'nearest' });
        }
        writing.current = false;
      }
      ids = ed.deltaDecorations(
        [],
        [
          {
            range: {
              startLineNumber: pos.lineNumber,
              startColumn: 1,
              endLineNumber: pos.lineNumber,
              endColumn: 1,
            },
            options: { isWholeLine: true, className: 'sync-line' },
          },
        ],
      );
    }
    clear.current = () => {
      hit?.classList.remove('sync-hit');
      if (ed && ids.length && ed.getModel() === model) ed.deltaDecorations(ids, []);
    };
    timer.current = setTimeout(clear.current, 1500);
  }
  function go(n: number, column = 1) {
    const line = offset + n;
    if (source()) move(line, column, true, 'preview');
    else {
      remember(line, column);
      pending.current = true;
      open();
    }
  }
  function locate(el: HTMLElement, focus = false) {
    move(lineOf(el) + offset, 1, focus);
  }
  const now = useRef({ move, remember, enabled, offset, raw });
  now.current = { move, remember, enabled, offset, raw };

  useLayoutEffect(() => {
    ignored.current = { source: -1, preview: -1 };
    const pos = last.current;
    if (!pos || pos.docId !== docId) {
      last.current = null;
      pending.current = false;
      return;
    }
    if ((split || mode === 'source') && !source()) return;
    let id = 0,
      tries = 0;
    const restore = () => {
      if (mode === 'visual' || visualSplit) {
        if (!visual.current && tries++ < 90) {
          id = requestAnimationFrame(restore);
          return;
        }
        const index = visualRanges(now.current.raw).findLastIndex((r) => r.line <= pos.line);
        visual.current?.jumpToBlock(Math.max(0, index));
        if (visualSplit) {
          ignored.current.source = visualPane()?.scrollTop ?? -1;
          now.current.move(pos.line, pos.column, false, 'source');
        }
      } else {
        const matches = pos.block
          ? Array.from(root()?.querySelectorAll<HTMLElement>('[data-block]') || []).filter(
              (el) => el.dataset.block === pos.block,
            )
          : [];
        const block = matches.length === 1 ? matches[0] : undefined;
        now.current.move(block ? lineOf(block) + now.current.offset : pos.line, pos.column, pending.current);
      }
      pending.current = false;
    };
    id = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(id);
  }, [docId, mode, editor]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clear.current();
    },
    [docId, mode],
  );
  useEffect(() => {
    if (mode !== 'visual' && !visualSplit) return;
    const box = area.current;
    let cached = '',
      ranges: ReturnType<typeof visualRanges> = [];
    const track = () => {
      const dom = box?.querySelector('.tiptap-content');
      const node = window.getSelection()?.anchorNode;
      if (!dom || !node || !dom.contains(node)) return;
      const i = Array.from(dom.children).findIndex((child) => child.contains(node));
      if (cached !== now.current.raw) {
        cached = now.current.raw;
        ranges = visualRanges(cached);
      }
      const range = ranges[i];
      if (range) now.current.remember(range.line);
    };
    document.addEventListener('selectionchange', track);
    return () => document.removeEventListener('selectionchange', track);
  }, [mode, docId]);

  useEffect(() => {
    const pane = root(),
      ed = source();
    const box = area.current;
    let frame = 0,
      anchors: number[][] | null = null;
    let reading: HTMLElement[] | null = null;
    function measure() {
      const left = visualPane();
      if (!pane || (!ed && !left)) return [];
      const maxY = pane.scrollHeight - pane.clientHeight,
        maxX = left ? left.scrollHeight-left.clientHeight : ed!.getScrollHeight() - ed!.getLayoutInfo().height;
      if (maxX <= 0 || maxY <= 0) return [];
      const points = [[0, 0]],
        top = pane.getBoundingClientRect().top - pane.scrollTop;
      const visualTops = new Map<number,number>();
      if (left) {
        const origin = left.getBoundingClientRect().top - left.scrollTop;
        visualRanges(now.current.raw).forEach((range,index)=>{
          const child = left.children[index];
          if (child) visualTops.set(range.line, child.getBoundingClientRect().top-origin);
        });
      }
      for (const el of pane.querySelectorAll<HTMLElement>('[data-source-line]')) {
        if (
          el.closest('.sql-canvas,.diagram') ||
          (el.closest('.source-embed') && !el.matches('.source-embed'))
        )
          continue;
        const line = lineOf(el) + now.current.offset;
        const x = left ? visualTops.get(line) : ed!.getTopForLineNumber(line),
          y = el.getBoundingClientRect().top - top;
        if (x === undefined) continue;
        const prev = points[points.length - 1];
        if (x > prev[0] && y > prev[1] && x < maxX && y < maxY) points.push([x, y]);
      }
      points.push([maxX, maxY]);
      return points;
    }
    const invalidate = () => {
      anchors = null;
      reading = null;
    };
    const resize = new ResizeObserver(invalidate);
    if (pane?.firstElementChild) resize.observe(pane.firstElementChild);
    if (pane) resize.observe(pane);
    const mutation = new MutationObserver(invalidate);
    if (pane) mutation.observe(pane, { childList: true, subtree: true, characterData: true });
    // Editors scroll the caret into view while typing. That is not a request
    // to reposition the other pane. Explicit scrolling takes priority.
    let typingUntil = 0;
    function typing() {
      cancelAnimationFrame(frame);
      typingUntil = performance.now()+400;
      invalidate();
    }
    function userScroll() { typingUntil = 0; }
    function sync(side: 'source' | 'preview') {
      if (side === 'source' && performance.now()<typingUntil) return;
      const left = visualPane();
      const value = side === 'source' ? left?.scrollTop ?? ed?.getScrollTop() : pane?.scrollTop;
      if (value === undefined || value === ignored.current[side]) return;
      ignored.current[side] = -1;
      cancelAnimationFrame(frame);
      const version = revision.current;
      frame = requestAnimationFrame(() => {
        if (version !== revision.current || value === ignored.current[side]) return;
        if (side === 'preview' && pane) {
          const top = pane.getBoundingClientRect().top + pane.clientHeight * 0.12;
          reading ??= Array.from(pane.querySelectorAll<HTMLElement>('[data-source-line]')).filter(
            (el) => !el.parentElement?.closest('.source-embed,.sql-canvas,.diagram'),
          );
          let lo = 0,
            hi = reading.length;
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (reading[mid].getBoundingClientRect().top <= top) lo = mid + 1;
            else hi = mid;
          }
          const el = reading[Math.max(0, lo - 1)];
          if (el) now.current.remember(lineOf(el) + now.current.offset, 1, el);
        } else if (ed) now.current.remember(ed.getVisibleRanges()[0]?.startLineNumber || 1);
        if (!now.current.enabled || !pane || !(left || (split && ed?.getModel()))) return;
        anchors ??= measure();
        if (!anchors.length) return;
        if (side === 'source') {
          pane.scrollTop = interpolate(anchors, value, 0);
          ignored.current.preview = pane.scrollTop;
        } else if (left) {
          left.scrollTop = interpolate(anchors,value,1);
          ignored.current.source = left.scrollTop;
        } else if (ed) {
          writing.current = true;
          ed.setScrollTop(interpolate(anchors, value, 1), 1);
          ignored.current.source = ed.getScrollTop();
          writing.current = false;
        }
      });
    }
    function click(e: MouseEvent) {
      if (
        !(e.target instanceof Element) ||
        e.defaultPrevented ||
        e.target.closest(interactive) ||
        !window.getSelection()?.isCollapsed
      )
        return;
      const el = e.target.closest<HTMLElement>('[data-source-line]');
      if (!el) return;
      cancelAnimationFrame(frame);
      ignored.current.preview = pane?.scrollTop ?? -1;
      const n = lineOf(el) + now.current.offset;
      if (split || visualSplit) now.current.move(n, 1, true, 'preview');
      else now.current.remember(n, 1, el);
    }
    const scroll = () => sync('preview');
    const visualScroll = (e: Event) => { if (e.target === visualPane()) sync('source'); };
    if (visualSplit) box?.addEventListener('scroll', visualScroll, true);
    box?.addEventListener('beforeinput', typing, true);
    box?.addEventListener('wheel', userScroll, true);
    box?.addEventListener('pointerdown', userScroll, true);
    pane?.addEventListener('scroll', scroll);
    pane?.addEventListener('click', click);
    const subs = ed
      ? [
          ed.onDidContentSizeChange(invalidate),
          ed.onDidLayoutChange(invalidate),
          ed.onDidChangeModelContent(typing),
          ed.onDidScrollChange((e) => {
            if (e.scrollTopChanged && !writing.current) sync('source');
          }),
          ed.onDidChangeCursorPosition((e) => {
            if (e.source !== 'api') now.current.remember(e.position.lineNumber, e.position.column);
          }),
          ed.onMouseUp((e) => {
            const p = e.target.position;
            // Monaco reports CONTENT_TEXT (6) and CONTENT_EMPTY (7) inside the code area.
            if (
              p &&
              ed.getSelection()?.isEmpty() &&
              e.event.leftButton &&
              (e.target.type === 6 || e.target.type === 7)
            ) {
              cancelAnimationFrame(frame);
              now.current.move(p.lineNumber, p.column, false, 'source');
            }
          }),
        ]
      : [];
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      box?.removeEventListener('scroll', visualScroll, true);
      box?.removeEventListener('beforeinput', typing, true);
      box?.removeEventListener('wheel', userScroll, true);
      box?.removeEventListener('pointerdown', userScroll, true);
      pane?.removeEventListener('scroll', scroll);
      pane?.removeEventListener('click', click);
      subs.forEach((s) => s.dispose());
    };
  }, [docId, mode, editor, markdown]);
  return {
    enabled,
    toggle,
    go,
    move,
    locate,
    ready: (ed: Ed) => {
      setEditor(ed);
      ed.onDidDispose(() => setEditor((prev) => (prev === ed ? null : prev)));
    },
  };
}
