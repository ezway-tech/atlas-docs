import Viewer from 'bpmn-js/lib/NavigatedViewer';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';
import { bindHostZoom, element, emitZoomState, enableMiddlePan } from './dom';

export async function render({ text }) {
  document.body.classList.add('viewer-bleed');
  const host = element('div');
  host.className = 'bpmn-host';

  const inspector = element('div');
  inspector.className = 'bpmn-inspector is-hidden';

  const viewer = new Viewer({ container: host, moveCanvas: { enabled: false } });
  await viewer.importXML(text);
  // Keep task text above the transparent hit areas used for diagram clicks.
  host.querySelectorAll('.djs-visual').forEach(visual => visual.parentElement.append(visual));
  const canvas = viewer.get('canvas');
  const eventBus = viewer.get('eventBus');

  const syncPct = () => {
    emitZoomState(canvas.zoom(), 0.2, 4);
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

  bindHostZoom({
    onRestore: value => canvas.zoom(value),
    onZoomOut: () => canvas.zoom(Math.max(0.2, canvas.zoom() / 1.2)),
    onZoomIn: () => canvas.zoom(Math.min(4, canvas.zoom() * 1.2)),
    onReset: () => canvas.zoom('fit-viewport', 'auto'),
  });
  enableMiddlePan(host, (dx, dy) => canvas.scroll({ dx, dy }));
}
