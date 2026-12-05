import mxgraph from 'mxgraph';
import { inflateSync, strFromU8 } from 'fflate';
import { select, element, toolbar, xml } from './dom';
export function render({ text }) {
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
    if (pages.length > 1) {
      const names = pages.map((p, i) => i + 1 + ' · ' + (p.getAttribute('name') || ''));
      select(names, (n) => show(names.indexOf(n)), toolbar()).value = names[index];
    }
    const host = element('div');
    host.style.cssText = 'width:100%;height:calc(100vh - 56px);min-height:240px;overflow:auto';
    let model = pages[index]?.firstElementChild || doc.documentElement;
    if (pages[index] && !pages[index].firstElementChild) {
      const packed = Uint8Array.from(atob(pages[index].textContent.trim()), (c) => c.charCodeAt(0));
      model = xml(decodeURIComponent(strFromU8(inflateSync(packed)))).documentElement;
    }
    graph = new mxGraph(host);
    graph.setEnabled(false);
    new mxCodec(model.ownerDocument).decode(model, graph.getModel());
    graph.fit();
  }
  show(0);
}
