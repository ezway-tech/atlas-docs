import mxgraph from 'mxgraph';
import { inflateSync, strFromU8 } from 'fflate';
import { element, hostControls, xml } from './dom';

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

    const zoomBar = element('div', null, viewport);
    zoomBar.className = 'viewer-zoom-bar';
    const zoomOut = element('button', '−', zoomBar);
    zoomOut.setAttribute('aria-label', 'Zoom out');
    const fitBtn = element('button', 'Fit', zoomBar);
    fitBtn.setAttribute('aria-label', 'Fit to view');
    const zoomIn = element('button', '+', zoomBar);
    zoomIn.setAttribute('aria-label', 'Zoom in');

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

    function fit() {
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
    }

    zoomOut.onclick = () => graph.zoomOut();
    zoomIn.onclick = () => graph.zoomIn();
    fitBtn.onclick = () => fit();

    requestAnimationFrame(fit);
    new ResizeObserver(() => fit()).observe(host);
  }
  show(0);
}
