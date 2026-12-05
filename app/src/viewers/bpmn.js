import Viewer from 'bpmn-js/lib/NavigatedViewer';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';
import { element } from './dom';

export async function render({ text }) {
  document.body.classList.add('viewer-bleed');
  const host = element('div');
  host.className = 'bpmn-host';

  const zoomBar = element('div');
  zoomBar.className = 'viewer-zoom-bar';
  const zoomOut = element('button', '−', zoomBar);
  zoomOut.setAttribute('aria-label', 'Zoom out');
  const fitBtn = element('button', 'Fit', zoomBar);
  fitBtn.setAttribute('aria-label', 'Fit to view');
  const zoomPct = element('span', '100%', zoomBar);
  zoomPct.className = 'viewer-zoom-pct';
  const zoomIn = element('button', '+', zoomBar);
  zoomIn.setAttribute('aria-label', 'Zoom in');

  const inspector = element('div');
  inspector.className = 'bpmn-inspector is-hidden';

  const viewer = new Viewer({ container: host });
  await viewer.importXML(text);
  const canvas = viewer.get('canvas');
  const eventBus = viewer.get('eventBus');

  const syncPct = () => {
    zoomPct.textContent = `${Math.round(canvas.zoom() * 100)}%`;
  };
  canvas.zoom('fit-viewport', 'auto');
  syncPct();

  eventBus.on('canvas.viewbox.changed', syncPct);
  eventBus.on('selection.changed', ({ newSelection }) => {
    const el = newSelection?.[0];
    inspector.replaceChildren();
    if (!el || !el.businessObject) {
      inspector.classList.add('is-hidden');
      return;
    }
    const bo = el.businessObject;
    const typeName = String(bo.$type || '').replace(/^bpmn:/, '');
    const docs = (bo.documentation || []).map((d) => d.text).filter(Boolean).join('\n');
    const head = element('div', null, inspector);
    head.className = 'bpmn-inspector-head';
    element('strong', bo.name || el.id, head);
    element('span', typeName || 'Element', head);
    element('code', el.id, inspector).className = 'bpmn-inspector-id';
    if (docs) element('p', docs, inspector).className = 'bpmn-inspector-doc';
    inspector.classList.remove('is-hidden');
  });

  zoomOut.onclick = () => canvas.zoom(Math.max(0.2, canvas.zoom() / 1.2));
  zoomIn.onclick = () => canvas.zoom(Math.min(4, canvas.zoom() * 1.2));
  fitBtn.onclick = () => canvas.zoom('fit-viewport', 'auto');
}
