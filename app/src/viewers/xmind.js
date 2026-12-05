import { unzipSync, strFromU8 } from 'fflate';
import * as dagre from '@dagrejs/dagre';
import { xml, select, toolbar } from './dom';
const svgNS = 'http://www.w3.org/2000/svg';
function svgNode(tag, attrs, parent) {
  const n = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent.append(n);
  return n;
}
function xmlTopic(topic) {
  return {
    title: topic.querySelector(':scope > title')?.textContent,
    children: { attached: [...topic.querySelectorAll(':scope > children > topics > topic')].map(xmlTopic) },
  };
}
export function render({ bytes }) {
  const zip = unzipSync(new Uint8Array(bytes), {
    filter: (f) => ['content.json', 'content.xml'].includes(f.name) && f.originalSize < 32 * 1024 * 1024,
  });
  const sheets = zip['content.json']
    ? JSON.parse(strFromU8(zip['content.json']))
    : [...xml(strFromU8(zip['content.xml'])).querySelectorAll('sheet')].map((s) => ({
        title: s.querySelector(':scope > title')?.textContent,
        rootTopic: xmlTopic(s.querySelector(':scope > topic')),
      }));
  const names = sheets.map((s, i) => i + 1 + ' · ' + (s.title || ''));
  function show(i) {
    document.body.replaceChildren();
    if (names.length > 1) select(names, (n) => show(names.indexOf(n)), toolbar()).value = names[i];
    const graph = new dagre.graphlib.Graph().setGraph({ rankdir: 'LR' }).setDefaultEdgeLabel(() => ({}));
    let index = 0;
    function add(topic, parent) {
      const id = String(++index),
        label = String(topic.title || '');
      graph.setNode(id, { label, width: Math.max(60, label.length * 9 + 18), height: 32 });
      if (parent) graph.setEdge(parent, id);
      Object.values(topic.children || {})
        .flat()
        .forEach((c) => add(c, id));
    }
    add(sheets[i].rootTopic);
    dagre.layout(graph);
    const size = graph.graph();
    const svg = svgNode(
      'svg',
      { width: size.width, height: size.height, viewBox: '0 0 ' + size.width + ' ' + size.height },
      document.body,
    );
    for (const e of graph.edges())
      svgNode(
        'polyline',
        {
          points: graph
            .edge(e)
            .points.map((p) => p.x + ',' + p.y)
            .join(' '),
          fill: 'none',
          stroke: '#748499',
        },
        svg,
      );
    for (const id of graph.nodes()) {
      const n = graph.node(id);
      svgNode(
        'rect',
        { x: n.x - n.width / 2, y: n.y - 16, width: n.width, height: 32, rx: 5, fill: '#dce8fa' },
        svg,
      );
      svgNode('text', { x: n.x, y: n.y + 5, 'text-anchor': 'middle', fill: '#1e2c44' }, svg).textContent = n.label;
    }
  }
  show(0);
}
