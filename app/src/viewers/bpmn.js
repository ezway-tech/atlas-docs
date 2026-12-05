import Viewer from 'bpmn-js/lib/NavigatedViewer';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';
export async function render({ text }) {
  document.body.classList.add('viewer-bleed');
  const viewer = new Viewer({ container: document.body });
  await viewer.importXML(text);
  viewer.get('canvas').zoom('fit-viewport');
}
