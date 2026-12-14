import mxgraph from 'mxgraph';
import { inflateSync, strFromU8 } from 'fflate';
import { bindHostZoom, element, emitZoomState, enableMiddlePan, hostControls, xml } from './dom';

export function render({ text }) {
  document.body.classList.add('viewer-bleed');
  window.mxLoadResources = false;
  window.mxLoadStylesheets = false;
  const mx = mxgraph.call(window, {
    mxLoadResources: false,
    mxLoadStylesheets: false,
    mxForceIncludes: false,
    mxBasePath: '',
    mxImageBasePath: '',
    mxLanguage: 'none',
    mxDefaultLanguage: 'en',
    mxLanguages: [],
    mxResourceExtension: '.txt',
  });
  Object.assign(window, mx); // mxCodec resolves model constructors by their XML element names.
  const { mxGraph, mxCodec } = mx;
  const doc = xml(text),
    pages = [...doc.querySelectorAll('diagram')];
  let graph;

  function show(index) {
    graph?.destroy();
    document.body.replaceChildren();

    const shell = element('div');
    shell.className = 'viewer-stage-shell';

    if (pages.length > 1) {
      const names = pages.map((p, i) => i + 1 + ' · ' + (p.getAttribute('name') || ''));
      hostControls({
        select: {
          label: 'Page',
          value: String(index),
          options: names.map((n, idx) => ({ value: String(idx), label: n })),
        },
        onSelect: (v) => show(Number(v)),
      });
    }

    const viewport = element('div', null, shell);
    viewport.className = 'viewer-stage-viewport drawio-viewport';

    const host = element('div', null, viewport);
    host.className = 'drawio-host';

    let model = pages[index]?.firstElementChild || doc.documentElement;
    if (pages[index] && !pages[index].firstElementChild) {
      const packed = Uint8Array.from(atob(pages[index].textContent.trim()), (c) => c.charCodeAt(0));
      model = xml(decodeURIComponent(strFromU8(inflateSync(packed)))).documentElement;
    }
    graph = new mxGraph(host);
    graph.setEnabled(false);
    graph.centerZoom = true;
    new mxCodec(model.ownerDocument).decode(model, graph.getModel());

    const syncZoom = () => emitZoomState(graph.getView().scale, 0.1, 5);

    let manualZoom = false;
    function fit() {
      manualZoom = false;
      graph.fit(28, false, 0, true, false, false);
      const bounds = graph.getGraphBounds();
      const vw = host.clientWidth;
      const vh = host.clientHeight;
      if (bounds.width && bounds.height && vw && vh) {
        const view = graph.getView();
        const s = view.scale;
        const dx = Math.max(0, (vw - bounds.width) / 2 - bounds.x + view.translate.x * s) / s;
        const dy = Math.max(0, (vh - bounds.height) / 2 - bounds.y + view.translate.y * s) / s;
        view.setTranslate(dx, dy);
      }
      syncZoom();
    }

    bindHostZoom({
      onRestore: value => { manualZoom = true; graph.zoomTo(value); syncZoom(); },
      onZoomOut: () => {
        manualZoom = true;
        graph.zoomOut();
        syncZoom();
      },
      onZoomIn: () => {
        manualZoom = true;
        graph.zoomIn();
        syncZoom();
      },
      onReset: () => fit(),
    });
    enableMiddlePan(host);
    host.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        manualZoom = true;
        if (e.deltaY < 0) graph.zoomIn();
        else graph.zoomOut();
        syncZoom();
      },
      { passive: false },
    );

    const fitIfNeeded = () => { if (!manualZoom && host.isConnected) fit(); };
    requestAnimationFrame(fitIfNeeded);
    new ResizeObserver(fitIfNeeded).observe(host);
  }
  show(0);
}
