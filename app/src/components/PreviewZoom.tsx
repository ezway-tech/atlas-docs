'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Hand, Minus, Plus } from 'lucide-react';
import { Button } from './ui/controls';
import { Tooltip } from './Tooltip';
import { useLocale } from './LocaleProvider';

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
  const [scale, setScale] = useState(initial);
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
  type: 'panMove' | 'wheelZoom';
  dx?: number;
  dy?: number;
  deltaY?: number;
  clientX?: number;
  clientY?: number;
};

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
  const anchor = useRef<{x:number;y:number;localX:number;localY:number} | null>(null);
  const paintOffset = useCallback(() => {
    if (stageRef.current) stageRef.current.style.translate = offset.current.x + 'px ' + offset.current.y + 'px';
  }, []);
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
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
      const ratio = nextScale / oldScale;
      if (freePan && contentRef.current) {
        const rect = contentRef.current.getBoundingClientRect();
        const frame = vp.getBoundingClientRect();
        const x = anchorX + frame.left, y = anchorY + frame.top;
        anchor.current = {x,y,localX:(x-rect.left)/oldScale,localY:(y-rect.top)/oldScale};
      } else pendingScrollRef.current = {
        left: (vp.scrollLeft + anchorX) * ratio - anchorX,
        top: (vp.scrollTop + anchorY) * ratio - anchorY,
      };
      onScaleChange(() => nextScale);
    },
    [onScaleChange, freePan],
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

  useLayoutEffect(() => {
    const target = anchor.current;
    const rect = contentRef.current?.getBoundingClientRect();
    if (!target || !rect) return;
    offset.current.x += target.x - rect.left - target.localX * scale;
    offset.current.y += target.y - rect.top - target.localY * scale;
    paintOffset();
    anchor.current = null;
  }, [scale, paintOffset]);

  useEffect(() => {
    const pending = pendingScrollRef.current;
    const vp = viewportRef.current;
    if (!pending || !vp) return;
    pendingScrollRef.current = null;
    vp.scrollLeft = Math.max(0, pending.left);
    vp.scrollTop = Math.max(0, pending.top);
  }, [scale]);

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
    if (freePan) {
      let drag: {id:number;x:number;y:number;left:number;top:number} | null = null;
      let frame = 0;
      const down = (e:PointerEvent) => {
        if (drag || !(e.button === 1 || (e.button === 0 && (panModeRef.current || spaceHeldRef.current || e.altKey)))) return;
        e.preventDefault();
        vp.setPointerCapture(e.pointerId);
        drag = {id:e.pointerId,x:e.clientX,y:e.clientY,left:offset.current.x,top:offset.current.y};
        setDragging(true);
      };
      const move = (e:PointerEvent) => {
        if (drag?.id !== e.pointerId || !drag) return;
        offset.current = {x:drag.left+e.clientX-drag.x,y:drag.top+e.clientY-drag.y};
        if (!frame) frame = requestAnimationFrame(() => {frame=0; paintOffset();});
      };
      const end = (e:PointerEvent) => {
        if (drag?.id !== e.pointerId) return;
        if (e.type === 'pointerup') move(e);
        drag = null;
        if (vp.hasPointerCapture(e.pointerId)) vp.releasePointerCapture(e.pointerId);
        setDragging(false);
      };
      vp.addEventListener('pointerdown',down);
      vp.addEventListener('pointermove',move);
      vp.addEventListener('pointerup',end);
      vp.addEventListener('pointercancel',end);
      vp.addEventListener('lostpointercapture',end);
      return () => {
        cancelAnimationFrame(frame);
        vp.removeEventListener('pointerdown',down);
        vp.removeEventListener('pointermove',move);
        vp.removeEventListener('pointerup',end);
        vp.removeEventListener('pointercancel',end);
        vp.removeEventListener('lostpointercapture',end);
      };
    }
    let activeDrag: { x: number; y: number; scrollLeft: number; scrollTop: number; moved: boolean } | null = null;

    const onWindowMove = (e: MouseEvent) => {
      if (!activeDrag) return;
      const dx = e.clientX - activeDrag.x;
      const dy = e.clientY - activeDrag.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) activeDrag.moved = true;
      vp.scrollLeft = activeDrag.scrollLeft - dx;
      vp.scrollTop = activeDrag.scrollTop - dy;
    };

    const stopDrag = () => {
      if (!activeDrag) return;
      if (activeDrag.moved) {
        suppressNextClickRef.current = true;
        requestAnimationFrame(() => {
          suppressNextClickRef.current = false;
        });
      }
      activeDrag = null;
      setDragging(false);
      window.removeEventListener('mousemove', onWindowMove);
      window.removeEventListener('mouseup', stopDrag);
      window.removeEventListener('blur', stopDrag);
    };

    const onMouseDown = (e: MouseEvent) => {
      const isMiddle = e.button === 1;
      const isPanLeft = e.button === 0 && (panModeRef.current || spaceHeldRef.current || e.altKey);
      if (!isMiddle && !isPanLeft) return;
      e.preventDefault();
      e.stopPropagation();
      activeDrag = {
        x: e.clientX,
        y: e.clientY,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
        moved: false,
      };
      setDragging(true);
      window.addEventListener('mousemove', onWindowMove);
      window.addEventListener('mouseup', stopDrag);
      window.addEventListener('blur', stopDrag);
    };

    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (suppressNextClickRef.current || panModeRef.current || spaceHeldRef.current || e.altKey) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    vp.addEventListener('mousedown', onMouseDown, { capture: true, passive: false });
    vp.addEventListener('auxclick', onAuxClick, { capture: true, passive: false });
    vp.addEventListener('click', onClickCapture, { capture: true });
    return () => {
      stopDrag();
      vp.removeEventListener('mousedown', onMouseDown, { capture: true });
      vp.removeEventListener('auxclick', onAuxClick, { capture: true });
      vp.removeEventListener('click', onClickCapture, { capture: true });
    };
  }, [freePan, paintOffset]);

  useEffect(() => {
    if (!iframeRef) return;
    const onMessage = (event: MessageEvent) => {
      const frameWin = iframeRef.current?.contentWindow;
      if (!frameWin || event.source !== frameWin) return;
      const data = event.data as Partial<IframeGestureMessage> | null;
      if (!data || !data.__atlasHtmlGesture) return;
      const vp = viewportRef.current;
      if (!vp) return;
      if (data.type === 'panMove') {
        vp.scrollLeft -= Number(data.dx || 0);
        vp.scrollTop -= Number(data.dy || 0);
      } else if (data.type === 'wheelZoom') {
        const s = scaleRef.current;
        const cx = Number(data.clientX || 0) * s - vp.scrollLeft;
        const cy = Number(data.clientY || 0) * s - vp.scrollTop;
        zoomAtAnchor(Number(data.deltaY || 0), cx, cy);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [iframeRef, zoomAtAnchor]);

  const vw = vpSize.w || 720;
  const vh = vpSize.h || 420;
  const isDefault = scale === 1;
  const isZoomedOrPan = !isDefault || panMode || spaceHeld;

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
          width: `${scale < 1 ? Math.round(vw / scale) : vw}px`,
          height: `${scale < 1 ? Math.round(vh / scale) : vh}px`,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
        };
  } else if (!isDefault) {
    const baseW = baseSize.w || vw;
    const baseH = (fluidContent ? fluidHeight : baseSize.h) || baseSize.h || vh;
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
      className={vpClasses}
      style={freePan ? {overflow:'clip', touchAction:panMode?'none':undefined} : undefined}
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
        {(panMode || spaceHeld) && (
          <span
            role="application"
            aria-label={t('preview.zoom.pan')}
            className={dragging ? 'preview-zoom-pan-overlay is-dragging' : 'preview-zoom-pan-overlay'}
          />
        )}
      </span>
    </span>
  );
}
