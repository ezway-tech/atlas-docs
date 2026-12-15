/**
 * Keep the drag when the pointer leaves the preview and paint at most once per frame.
 * @param {Element} area
 * @param {{
 *   start: (event: PointerEvent) => boolean,
 *   move: (dx: number, dy: number) => void,
 *   end: () => void,
 *   blockClick?: boolean,
 * }} handlers
 */
export function bindPreviewDrag(area, { start, move, end, blockClick = true }) {
  let drag = null;
  let frame = 0;
  let suppressClick = false;

  function flush() {
    frame = 0;
    if (!drag) return;
    const { dx, dy } = drag;
    drag.dx = drag.dy = 0;
    if (dx || dy) move(dx, dy);
  }

  function onDown(event) {
    if (drag) return;
    suppressClick = false;
    if (!start(event)) return;
    const target = !blockClick && event.target instanceof Element ? event.target : area;
    target.setPointerCapture(event.pointerId);
    drag = { target, id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
    suppressClick = blockClick;
    if (blockClick || event.button === 1) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function onMove(event) {
    if (drag?.id !== event.pointerId) return;
    drag.dx += event.clientX - drag.x;
    drag.dy += event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    suppressClick ||= Boolean(drag.dx || drag.dy);
    if (!frame) frame = requestAnimationFrame(flush);
  }

  function stop() {
    if (!drag) return;
    cancelAnimationFrame(frame);
    flush();
    const { target, id } = drag;
    drag = null;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    end();
  }

  function onEnd(event) {
    if (drag?.id !== event.pointerId) return;
    if (event.type === 'pointerup') onMove(event);
    stop();
  }

  function onClick(event) {
    if ((event.detail === 0 && event.type === 'click') || (!suppressClick && event.button !== 1)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function onDragStart(event) {
    if (drag) event.preventDefault();
  }

  const listeners = {
    pointerdown: onDown, pointermove: onMove, pointerup: onEnd, pointercancel: onEnd,
    lostpointercapture: onEnd, click: onClick, auxclick: onClick, dragstart: onDragStart,
  };
  for (const [type, listener] of Object.entries(listeners)) area.addEventListener(type, listener, true);
  window.addEventListener('blur', stop);
  return () => {
    stop();
    for (const [type, listener] of Object.entries(listeners)) area.removeEventListener(type, listener, true);
    window.removeEventListener('blur', stop);
  };
}

/** @typedef {(dx: number, dy: number) => [number, number]} PanScroll */
/** @type {WeakMap<Element, PanScroll>} */
export const previewScrollAdapters = new WeakMap();

/**
 * Start with the scrollable area under the pointer, passing any movement left over to its parent.
 * @param {EventTarget|null} target
 * @param {Element} boundary
 * @param {WeakMap<Element, PanScroll>} [adapters]
 */
export function collectPanScrollers(target, boundary, adapters) {
  /** @type {PanScroll[]} */
  const scrollers = [];
  const root = boundary.ownerDocument.scrollingElement;
  const canScroll = (overflow, isRoot) => /^(auto|scroll|overlay)$/.test(overflow) || (isRoot && overflow === 'visible');
  for (let el = target instanceof Element ? target : boundary; el; el = el.parentElement) {
    const element = el;
    const customScroll = adapters?.get(element);
    const style = getComputedStyle(element);
    const horizontal = canScroll(style.overflowX, element === root);
    const vertical = canScroll(style.overflowY, element === root);
    if (customScroll || horizontal || vertical) {
      const rect = element.getBoundingClientRect();
      const unitX = element.offsetWidth ? rect.width / element.offsetWidth || 1 : 1;
      const unitY = element.offsetHeight ? rect.height / element.offsetHeight || 1 : 1;
      let remainderX = 0;
      let remainderY = 0;
      const rtl = style.direction === 'rtl';
      scrollers.push((dx, dy) => {
        if (customScroll) {
          const [x, y] = customScroll(dx / unitX, dy / unitY);
          return [x * unitX, y * unitY];
        }
        const maxX = horizontal ? element.scrollWidth - element.clientWidth : 0;
        const maxY = vertical ? element.scrollHeight - element.clientHeight : 0;
        if (!maxX && !maxY) return [dx, dy];
        const x = element.scrollLeft + dx / unitX + remainderX;
        const y = element.scrollTop + dy / unitY + remainderY;
        const left = maxX ? Math.max(rtl ? -maxX : 0, Math.min(rtl ? 0 : maxX, x)) : element.scrollLeft;
        const top = maxY ? Math.max(0, Math.min(maxY, y)) : element.scrollTop;
        element.scrollTo({ left, top, behavior: 'instant' });
        remainderX = maxX ? left - element.scrollLeft : 0;
        remainderY = maxY ? top - element.scrollTop : 0;
        return [maxX ? (x - left) * unitX : dx, maxY ? (y - top) * unitY : dy];
      });
    }
    if (element === boundary) break;
  }
  return scrollers;
}

/** @param {PanScroll[]} scrollers @param {number} dx @param {number} dy */
export function panScrollChain(scrollers, dx, dy) {
  for (const scroll of scrollers) {
    if (dx === 0 && dy === 0) break;
    [dx, dy] = scroll(dx, dy);
  }
  return [dx, dy];
}

/**
 * Track mouse panning in the parent, where the pointer can leave the sandboxed frame.
 * @param {Element} area
 * @param {{start: (event: PointerEvent) => boolean, move: (dx: number, dy: number) => void, end: () => void}} handlers
 * @param {boolean} immediate
 */
export function bindFrameMouseDrag(area, { start, move, end }, immediate = true) {
  let drag = null;
  let nextId = 0;
  let suppressClick = false;
  const send = (type, data) => parent.postMessage({ __atlasHtmlGesture: true, type, ...data }, '*');

  function begin() {
    if (drag.started) return;
    drag.started = true;
    suppressClick = true;
    send('panStart', { id: drag.id, clientX: drag.x, clientY: drag.y });
  }

  area.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || (drag && drag.pointerId !== event.pointerId)) return;
    if (drag) {
      if (drag.started) send('panEnd', { id: drag.id });
      drag = null;
      end();
    }
    suppressClick = false;
    if (!start(event)) return;
    drag = { id: ++nextId, pointerId: event.pointerId, x: event.clientX, y: event.clientY, started: false };
    if (immediate || event.button === 1) {
      event.preventDefault();
      event.stopImmediatePropagation();
      begin();
    }
  }, true);

  function trackEarly(event) {
    if (event.pointerId !== drag?.pointerId) return;
    if (!drag.started && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 2) return;
    begin();
    send('panTrack', { id: drag.id, clientX: event.clientX, clientY: event.clientY });
  }

  function endEarly(event) {
    if (event.pointerId !== drag?.pointerId) return;
    if (drag.started) {
      if (event.type === 'pointerup') trackEarly(event);
      send('panEnd', { id: drag.id });
    } else {
      drag = null;
      end();
    }
  }

  window.addEventListener('pointermove', trackEarly, true);
  window.addEventListener('pointerup', endEarly, true);
  window.addEventListener('pointercancel', endEarly, true);
  area.addEventListener('click', event => {
    if (!event.detail || !suppressClick) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  area.addEventListener('auxclick', event => { if (event.button === 1) event.preventDefault(); }, true);
  area.addEventListener('dragstart', event => { if (drag) event.preventDefault(); }, true);
  addEventListener('message', event => {
    if (event.source !== parent || !drag || event.data?.id !== drag.id) return;
    if (event.data.type === 'panDrag') move(event.data.dx, event.data.dy);
    else if (event.data.type === 'panEnd') {
      drag = null;
      end();
    }
  });
}

/**
 * @param {typeof bindPreviewDrag} bind
 * @param {typeof bindFrameMouseDrag} bindMouse
 * @param {typeof collectPanScrollers} collect
 * @param {typeof panScrollChain} scroll
 */
function installFrameGestures(bind, bindMouse, collect, scroll) {
  const root = document.documentElement;
  let panMode = false;
  let hostSpace = false;
  let space = false;
  let chain = [];
  const send = (type, data = {}) => parent.postMessage({ __atlasHtmlGesture: true, type, ...data }, '*');
  const move = (dx, dy) => {
    const [x, y] = scroll(chain, -dx, -dy);
    if (x || y) send('panMove', { dx: -x, dy: -y });
  };
  const start = event => {
    if (event.button !== 1 && !(event.button === 0 && (panMode || hostSpace || space || event.altKey))) return false;
    chain = collect(event.target, root);
    root.setAttribute('data-atlas-dragging', '');
    return true;
  };
  const end = () => root.removeAttribute('data-atlas-dragging');
  const style = document.createElement('style');
  style.textContent = ':root[data-atlas-pan] *{touch-action:none;cursor:grab!important}:root[data-atlas-dragging] *{cursor:grabbing!important}';
  root.append(style);
  addEventListener('message', event => {
    if (event.source !== parent || event.data?.type !== 'panMode') return;
    panMode = event.data.enabled === true;
    hostSpace = event.data.space === true;
    root.toggleAttribute('data-atlas-pan', panMode || hostSpace);
  });
  addEventListener('keydown', event => {
    if (event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest('input,textarea,select,button,a[href],summary,[contenteditable]')) return;
    event.preventDefault();
    space = true;
  }, true);
  addEventListener('keyup', event => { if (event.code === 'Space') space = false; }, true);
  addEventListener('blur', () => { space = false; });
  let pointerFrame = 0;
  let pointer;
  addEventListener('pointermove', event => {
    pointer = { clientX: event.clientX, clientY: event.clientY };
    if (!pointerFrame) pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      send('zoomPointer', pointer);
    });
  }, true);
  bindMouse(root, { start, move, end });
  bind(root, {
    start: event => event.pointerType === 'touch' && start(event),
    move,
    end,
  });
  addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey && !panMode) return;
    event.preventDefault();
    send('wheelZoom', { deltaY: event.deltaY, clientX: event.clientX, clientY: event.clientY });
  }, { capture: true, passive: false });
  send('ready');
}

// The sandbox receives a self-contained script. Pass dependencies explicitly so no imports are needed there.
export const frameGestureScript = `(${installFrameGestures})(${bindPreviewDrag},${bindFrameMouseDrag},${collectPanScrollers},${panScrollChain});`;
