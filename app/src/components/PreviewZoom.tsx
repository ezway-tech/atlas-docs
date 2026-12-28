'use client';
import {useViewState} from './ViewMemory';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Hand, Minus, Plus } from 'lucide-react';
import { Button } from './ui/controls';
import { Tooltip } from './Tooltip';
import { useLocale } from './LocaleProvider';
import { bindPreviewDrag, collectPanScrollers, panScrollChain, previewScrollAdapters } from '@/lib/preview-pan.mjs';

export const PREVIEW_ZOOM_MIN = 0.25;
export const PREVIEW_ZOOM_MAX = 3;
export const PREVIEW_ZOOM_STEP = 1.2;

/**
 * Step preview zoom within [min, max], snapping close values back to 100%
 * so round-trip zoom returns cleanly to 1.
 */
export function stepPreviewZoom(
  current: number,
  factor: number,
  min = PREVIEW_ZOOM_MIN,
  max = PREVIEW_ZOOM_MAX,
): number {
  const next = Math.min(max, Math.max(min, current * factor));
  return Math.abs(next - 1) < 0.02 ? 1 : Number(next.toFixed(4));
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, [contenteditable="true"], .monaco-editor')) return true;
  return false;
}

export type PreviewZoomHandle = {
  scale: number;
  min?: number;
  max?: number;
  panMode?: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onReset: () => void;
  onTogglePan?: () => void;
};

/**
 * Shared zoom state hook for React-rendered Markdown previews.
 */
export function usePreviewZoom(initial = 1) {
  const [scale, setScale] = useViewState('scale',initial);
  const [panMode, setPanMode] = useState(false);

  const zoomOut = useCallback(() => setScale((s) => stepPreviewZoom(s, 1 / PREVIEW_ZOOM_STEP)), []);
  const zoomIn = useCallback(() => setScale((s) => stepPreviewZoom(s, PREVIEW_ZOOM_STEP)), []);
  const reset = useCallback(() => setScale(1), []);
  const togglePan = useCallback(() => setPanMode((p) => !p), []);

  const handle = useMemo<PreviewZoomHandle>(
    () => ({
      scale,
      panMode,
      onZoomOut: zoomOut,
      onZoomIn: zoomIn,
      onReset: reset,
      onTogglePan: togglePan,
    }),
    [scale, panMode, zoomOut, zoomIn, reset, togglePan],
  );

  return {
    scale,
    setScale,
    panMode,
    setPanMode,
    zoomOut,
    zoomIn,
    reset,
    togglePan,
    handle,
  };
}

/**
 * Compact zoom/pan pill group rendered inside PreviewHeader actions.
 */
export function PreviewZoomControls({
  scale,
  min = PREVIEW_ZOOM_MIN,
  max = PREVIEW_ZOOM_MAX,
  panMode,
  onZoomOut,
  onZoomIn,
  onReset,
  onTogglePan,
}: PreviewZoomHandle) {
  const { t } = useLocale();
  const pct = Math.round(scale * 100);
  return (
    <span className="preview-mode-group preview-zoom-group" role="group" aria-label={t('preview.zoom.title')}>
      <Tooltip content={t('preview.zoom.zoomOut')}>
        <Button
          type="button"
          className="preview-mode-btn preview-zoom-btn"
          aria-label={t('preview.zoom.zoomOut')}
          disabled={scale <= min + 0.001}
          onClick={onZoomOut}
        >
          <Minus size={14} />
        </Button>
      </Tooltip>
      <Tooltip content={t('common.reset')}>
        <Button
          type="button"
          className="preview-mode-btn preview-zoom-reset"
          aria-label={`${t('preview.zoom.scaleAria')}: ${pct}%`}
          onClick={onReset}
        >
          {pct}%
        </Button>
      </Tooltip>
      <Tooltip content={t('preview.zoom.zoomIn')}>
        <Button
          type="button"
          className="preview-mode-btn preview-zoom-btn"
          aria-label={t('preview.zoom.zoomIn')}
          disabled={scale >= max - 0.001}
          onClick={onZoomIn}
        >
          <Plus size={14} />
        </Button>
      </Tooltip>
      {onTogglePan && (
        <Tooltip content={t('preview.zoom.pan')}>
          <Button
            type="button"
            className="preview-mode-btn preview-zoom-btn"
            aria-label={t('preview.zoom.pan')}
            aria-pressed={Boolean(panMode)}
            onClick={onTogglePan}
          >
            <Hand size={14} />
          </Button>
        </Tooltip>
      )}
    </span>
  );
}

export type IframeGestureMessage = {
  __atlasHtmlGesture: true;
  type: 'ready' | 'panStart' | 'panTrack' | 'panMove' | 'panEnd' | 'wheelZoom' | 'zoomPointer';
  id?: number;
  dx?: number;
  dy?: number;
  deltaY?: number;
  clientX?: number;
  clientY?: number;
};

function trackFramePan(frame: HTMLIFrameElement, id: number, x: number, y: number, scale: number) {
  const rect = frame.getBoundingClientRect();
  const target = frame.contentWindow;
  const shield = document.createElement('div');
  shield.className = 'preview-pan-shield';
  shield.setAttribute('aria-hidden', 'true');
  let lastX = rect.left + x * scale;
  let lastY = rect.top + y * scale;
  let dx = 0, dy = 0, tick = 0;
  let pointerId: number | null = null;
  let ended = false;

  function flush() {
    tick = 0;
    if (dx || dy) target?.postMessage({ type: 'panDrag', id, dx: dx / scale, dy: dy / scale }, '*');
    dx = dy = 0;
  }

  function queue(clientX: number, clientY: number) {
    dx += clientX - lastX;
    dy += clientY - lastY;
    lastX = clientX;
    lastY = clientY;
    if (!tick) tick = requestAnimationFrame(flush);
  }

  function move(event: PointerEvent) {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    if (event.type !== 'pointerup' && !event.buttons) {
      stop();
      return;
    }
    if (event.type === 'pointermove' && pointerId === null) {
      pointerId = event.pointerId;
      shield.setPointerCapture(pointerId);
    }
    queue(event.clientX, event.clientY);
  }

  function stop() {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(tick);
    flush();
    target?.postMessage({ type: 'panEnd', id }, '*');
    shield.remove();
    window.removeEventListener('blur', stop);
  }

  shield.addEventListener('pointermove', move);
  shield.addEventListener('pointerdown', stop);
  shield.addEventListener('pointerup', event => {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    move(event);
    stop();
  });
  shield.addEventListener('pointercancel', stop);
  shield.addEventListener('lostpointercapture', stop);
  window.addEventListener('blur', stop);
  document.body.append(shield);
  return {
    stop,
    moveFromFrame(x: number, y: number) {
      if (!ended && pointerId === null) queue(rect.left + x * scale, rect.top + y * scale);
    },
  };
}

export function useFrameMousePan(iframeRef: RefObject<HTMLIFrameElement | null> | undefined, scaleRef?: RefObject<number>) {
  useEffect(() => {
    if (!iframeRef) return;
    let activePan: ({ id: number } & ReturnType<typeof trackFramePan>) | null = null;
    const onMessage = (event: MessageEvent) => {
      const iframe = iframeRef.current;
      if (!iframe || event.source !== iframe.contentWindow) return;
      const data = event.data as Partial<IframeGestureMessage> | null;
      if (!data?.__atlasHtmlGesture) return;
      if (data.type === 'panStart' && Number.isFinite(data.id) && Number.isFinite(data.clientX) && Number.isFinite(data.clientY)) {
        activePan?.stop();
        activePan = { id: data.id!, ...trackFramePan(iframe, data.id!, data.clientX!, data.clientY!, scaleRef?.current ?? 1) };
      } else if (data.type === 'panTrack' && activePan?.id === data.id && Number.isFinite(data.clientX) && Number.isFinite(data.clientY)) {
        activePan?.moveFromFrame(data.clientX!, data.clientY!);
      } else if (data.type === 'panEnd' && activePan?.id === data.id) {
        activePan?.stop();
        activePan = null;
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      activePan?.stop();
    };
  }, [iframeRef, scaleRef]);
}

type PreviewZoomStageProps = {
  mode?: 'iframe' | 'content';
  freePan?: boolean;
  fluidContent?: boolean;
  scale: number;
  panMode: boolean;
  onScaleChange: (updater: (prev: number) => number) => void;
  onTogglePan?: () => void;
  viewportClassName?: string;
  contentClassName?: string;
  iframeRef?: RefObject<HTMLIFrameElement | null>;
  children: ReactNode;
};

/**
 * Unified zoomable & pannable viewport for embedded Markdown previews.
 * Supports middle-mouse drag, Space+drag, Alt+drag, sticky Pan mode,
 * Ctrl/Meta+wheel zoom, and forwarded gestures from sandboxed iframes.
 */
export function PreviewZoomStage({
  mode = 'content',
  freePan = false,
  fluidContent = false,
  scale,
  panMode,
  onScaleChange,
  onTogglePan,
  viewportClassName,
  contentClassName,
  iframeRef,
  children,
}: PreviewZoomStageProps) {
  const { t } = useLocale();
  const viewportRef = useRef<HTMLSpanElement | null>(null);
  const contentRef = useRef<HTMLSpanElement | null>(null);
  const stageRef = useRef<HTMLSpanElement>(null);
  const offset = useRef({x:0,y:0});
  const pointer = useRef<{x:number;y:number} | null>(null);
  const paintOffset = useCallback(() => {
    if (stageRef.current) stageRef.current.style.translate = offset.current.x + 'px ' + offset.current.y + 'px';
  }, []);
  const previous = useRef({scale, left:0, top:0, width:0, height:0});
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  useFrameMousePan(iframeRef, scaleRef);
  const panModeRef = useRef(panMode);
  panModeRef.current = panMode;

  const [vpSize, setVpSize] = useState({ w: 0, h: 0 });
  const [baseSize, setBaseSize] = useState({ w: 0, h: 0 });
  const [fluidHeight, setFluidHeight] = useState(0);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const spaceHeldRef = useRef(false);
  spaceHeldRef.current = spaceHeld;
  const [dragging, setDragging] = useState(false);

  const zoomAtAnchor = useCallback(
    (deltaY: number, anchorX: number, anchorY: number) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const oldScale = scaleRef.current;
      const nextScale = stepPreviewZoom(oldScale, deltaY < 0 ? 1.15 : 1 / 1.15);
      if (nextScale === oldScale) return;
      pointer.current = {x:anchorX,y:anchorY};
      onScaleChange(() => nextScale);
    },
    [onScaleChange],
  );

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const syncVp = () => {
      const w = vp.clientWidth;
      const h = vp.clientHeight;
      if (w > 0 && h > 0) {
        setVpSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    syncVp();
    const ro = new ResizeObserver(syncVp);
    ro.observe(vp);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (mode !== 'content') return;
    const el = contentRef.current;
    if (!el) return;
    const syncContent = () => {
      const w = Math.max(el.scrollWidth, el.offsetWidth);
      const h = Math.max(el.scrollHeight, el.offsetHeight);
      if (!(w > 0 && h > 0)) return;
      if (scaleRef.current === 1) {
        setBaseSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
        setFluidHeight((prev) => (prev === h ? prev : h));
      } else if (fluidContent) {
        setFluidHeight((prev) => (prev === h ? prev : h));
      } else {
        setBaseSize((prev) => (prev.w === 0 ? { w, h } : prev));
      }
    };
    syncContent();
    const ro = new ResizeObserver(syncContent);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, children, scale, fluidContent]);

  // All scale changes (toolbar, keyboard and wheel) use the same viewport point.
  // Save the old origin before the browser can clamp scrolling on zoom-out.
  const rememberOrigin = useCallback(() => {
    const vp = viewportRef.current, stage = stageRef.current;
    if (!vp || !stage) return;
    previous.current = {
      scale, width:vp.clientWidth, height:vp.clientHeight,
      left:stage.offsetLeft + offset.current.x - vp.scrollLeft,
      top:stage.offsetTop + offset.current.y - vp.scrollTop,
    };
  }, [scale]);
  const panStage = useCallback((dx: number, dy: number) => {
    offset.current.x += dx;
    offset.current.y += dy;
    paintOffset();
    rememberOrigin();
  }, [paintOffset, rememberOrigin]);
  useLayoutEffect(() => {
    const vp = viewportRef.current, stage = stageRef.current;
    if (!vp || !stage) return;
    const old = previous.current;
    if (old.scale !== scale) {
      const point = pointer.current;
      const x = point && point.x >= 0 && point.x <= old.width ? point.x : old.width / 2;
      const y = point && point.y >= 0 && point.y <= old.height ? point.y : old.height / 2;
      const ratio = scale / old.scale;
      const left = x - (x - old.left) * ratio - stage.offsetLeft;
      const top = y - (y - old.top) * ratio - stage.offsetTop;
      if (freePan) {
        offset.current = {x:left,y:top};
        paintOffset();
      } else {
        vp.scrollLeft = -left;
        vp.scrollTop = -top;
      }
    }
    rememberOrigin();
  }, [scale, freePan, paintOffset, rememberOrigin, vpSize, baseSize, fluidHeight]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && !panModeRef.current) return;
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      zoomAtAnchor(e.deltaY, e.clientX - rect.left, e.clientY - rect.top);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [zoomAtAnchor]);

  useEffect(() => {
    const isInteractiveTarget = (target: EventTarget | null) =>
      target instanceof HTMLElement && Boolean(target.closest('button, a[href], summary, [role="button"]'));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isEditableTarget(e.target) || isInteractiveTarget(e.target)) return;
      if (viewportRef.current?.matches(':hover') || viewportRef.current?.contains(document.activeElement)) {
        e.preventDefault();
        setSpaceHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    const onBlur = () => setSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    let scrollers: ReturnType<typeof collectPanScrollers> = [];
    return bindPreviewDrag(vp, {
      start(event) {
        if (!(event.target instanceof Element) || event.target.closest('.preview-zoom-viewport') !== vp) return false;
        if (event.button !== 1 && !(event.button === 0 && (panModeRef.current || spaceHeldRef.current || event.altKey))) return false;
        if (!freePan) scrollers = collectPanScrollers(event.target, vp, previewScrollAdapters);
        setDragging(true);
        return true;
      },
      move(dx, dy) {
        if (freePan) panStage(dx, dy);
        else panScrollChain(scrollers, -dx, -dy);
      },
      end() { setDragging(false); },
    });
  }, [freePan, panStage]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!iframeRef || !vp) return;
    const scrollers = collectPanScrollers(vp, vp);
    const onMessage = (event: MessageEvent) => {
      const iframe = iframeRef.current;
      const frameWin = iframe?.contentWindow;
      if (!iframe || !frameWin || event.source !== frameWin) return;
      const data = event.data as Partial<IframeGestureMessage> | null;
      if (!data || !data.__atlasHtmlGesture) return;
      // The frame reports logical CSS pixels. The scroll container uses displayed pixels.
      const s = scaleRef.current;
      if (data.type === 'ready') {
        frameWin.postMessage({ type: 'panMode', enabled: panModeRef.current, space: spaceHeldRef.current }, '*');
      } else if (data.type === 'panMove') {
        const dx = Number(data.dx || 0) * s;
        const dy = Number(data.dy || 0) * s;
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
        if (freePan) panStage(dx, dy);
        else panScrollChain(scrollers, -dx, -dy);
      } else if (data.type === 'wheelZoom' || data.type === 'zoomPointer') {
        const frameRect = iframe.getBoundingClientRect();
        const vpRect = vp.getBoundingClientRect();
        const cx = Number(data.clientX || 0) * s + frameRect.left - vpRect.left;
        const cy = Number(data.clientY || 0) * s + frameRect.top - vpRect.top;
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
        if (data.type === 'zoomPointer') pointer.current = {x:cx,y:cy};
        else zoomAtAnchor(Number(data.deltaY || 0), cx, cy);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [freePan, iframeRef, panStage, zoomAtAnchor]);

  useEffect(() => {
    iframeRef?.current?.contentWindow?.postMessage({ type: 'panMode', enabled: panMode, space: spaceHeld }, '*');
  }, [iframeRef, panMode, spaceHeld]);

  const vw = vpSize.w || 720;
  const vh = vpSize.h || 420;
  const isDefault = scale === 1;
  const isZoomedOrPan = !isDefault || panMode || spaceHeld;
  // Growing the viewport with its content leaves no scroll range for the vertical anchor.
  const unscaledHeight = (fluidContent && fluidHeight) || baseSize.h;

  let stageStyle: React.CSSProperties | undefined;
  let innerStyle: React.CSSProperties | undefined;

  if (mode === 'iframe') {
    stageStyle = isDefault
      ? { width: '100%', height: '100%' }
      : {
          width: `${scale > 1 ? Math.round(vw * scale) : vw}px`,
          height: `${scale > 1 ? Math.round(vh * scale) : vh}px`,
          overflow: 'hidden',
        };
    innerStyle = isDefault
      ? { width: '100%', height: '100%' }
      : {
          width: `${scale < 1 ? Math.ceil(vw / scale) : vw}px`,
          height: `${scale < 1 ? Math.ceil(vh / scale) : vh}px`,
          // CSS zoom changes the embedded document's rendering density.
          zoom: scale,
        };
  } else if (!isDefault) {
    const baseW = baseSize.w || vw;
    const baseH = unscaledHeight || vh;
    const virtualW = fluidContent && scale < 1 ? Math.round(vw / scale) : baseW;
    const scaledW = Math.max(1, Math.ceil(virtualW * scale));
    const scaledH = Math.max(1, Math.ceil(baseH * scale));
    stageStyle = {
      width: `${scaledW}px`,
      height: `${scaledH}px`,
      overflow: 'hidden',
      marginInline: scaledW < vw ? 'auto' : undefined,
    };
    innerStyle = {
      width: `${virtualW}px`,
      transform: `scale(${scale})`,
      transformOrigin: '0 0',
    };
  }

  const vpClasses = [
    'preview-zoom-viewport',
    viewportClassName,
    panMode || spaceHeld ? 'is-pan-ready' : '',
    dragging ? 'is-dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span
      ref={viewportRef}
      onScroll={rememberOrigin}
      onPointerMove={e=>{
        const rect=e.currentTarget.getBoundingClientRect();
        pointer.current={x:e.clientX-rect.left,y:e.clientY-rect.top};
      }}
      className={vpClasses}
      style={freePan ? {overflow:'clip'} : mode === 'content' && scale > 1 && unscaledHeight
        ? {height:unscaledHeight} : undefined}
      data-zoomed={!isDefault ? 'true' : undefined}
      data-pan-active={isZoomedOrPan ? 'true' : undefined}
      onKeyDown={(e) => {
        if (isEditableTarget(e.target)) return;
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          onScaleChange((s) => stepPreviewZoom(s, PREVIEW_ZOOM_STEP));
        } else if (e.key === '-') {
          e.preventDefault();
          onScaleChange((s) => stepPreviewZoom(s, 1 / PREVIEW_ZOOM_STEP));
        } else if (e.key === '0') {
          e.preventDefault();
          onScaleChange(() => 1);
        } else if ((e.key === 'h' || e.key === 'H') && onTogglePan) {
          e.preventDefault();
          onTogglePan();
        }
      }}
    >
      <span ref={stageRef} className="preview-zoom-stage" style={stageStyle}>
        <span
          ref={contentRef}
          className={['preview-zoom-content', contentClassName].filter(Boolean).join(' ')}
          style={innerStyle}
        >
          {children}
        </span>
      </span>
    </span>
  );
}
