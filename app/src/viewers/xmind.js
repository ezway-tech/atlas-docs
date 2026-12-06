import { unzipSync, strFromU8 } from 'fflate';
import * as dagre from '@dagrejs/dagre';
import { element, xml, hostControls, panZoomStage } from './dom';

const svgNS = 'http://www.w3.org/2000/svg';
function svgNode(tag, attrs, parent) {
  const n = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  parent.append(n);
  return n;
}

function xmlTopic(topic) {
  const notePlain = topic.querySelector(':scope > notes > plain')?.textContent || '';
  const labels = [...topic.querySelectorAll(':scope > labels > label')].map((l) => l.textContent).filter(Boolean);
  return {
    title: topic.querySelector(':scope > title')?.textContent,
    notes: notePlain ? { plain: { content: notePlain } } : undefined,
    labels,
    children: { attached: [...topic.querySelectorAll(':scope > children > topics > topic')].map(xmlTopic) },
  };
}

export function render({ bytes, dark, theme }) {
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
  let isDark = Boolean(dark);
  let activeTheme = theme || null;
  let activeIndex = 0;
  const collapsedKeys = new Set();

  function show(i) {
    activeIndex = i;
    document.body.replaceChildren();

    if (names.length > 1) {
      hostControls({
        select: {
          label: 'Sheet',
          value: String(i),
          options: names.map((n, idx) => ({ value: String(idx), label: n })),
        },
        onSelect: (v) => show(Number(v)),
      });
    }

    const graph = new dagre.graphlib.Graph()
      .setGraph({ rankdir: 'LR', ranksep: 56, nodesep: 20, marginx: 24, marginy: 24 })
      .setDefaultEdgeLabel(() => ({}));
    let index = 0;

    function add(topic, parent, depth, pathKey) {
      const id = String(++index);
      const label = String(topic.title || 'Topic');
      const kids = Object.values(topic.children || {}).flat();
      const collapsed = collapsedKeys.has(pathKey);
      const labels = Array.isArray(topic.labels) ? topic.labels : [];
      const noteText = topic.notes?.plain?.content || topic.notes?.html?.content?.replace(/<[^>]+>/g, ' ') || '';
      const display = collapsed && kids.length ? `${label} (+${kids.length})` : label;
      const padX = depth === 0 ? 34 : 26;
      const height = depth === 0 ? 40 : 34;
      const width = Math.max(84, display.length * 8.2 + padX);
      graph.setNode(id, {
        label: display,
        rawTitle: label,
        width,
        height,
        depth,
        pathKey,
        hasKids: kids.length > 0,
        collapsed,
        labels,
        noteText: String(noteText).trim(),
      });
      if (parent) graph.setEdge(parent, id);
      if (!collapsed) {
        kids.forEach((c, idx) => add(c, id, depth + 1, `${pathKey}.${idx}`));
      }
    }

    add(sheets[i].rootTopic, null, 0, `${i}`);
    dagre.layout(graph);
    const size = graph.graph();
    const w = Math.max(120, Math.ceil(size.width || 300));
    const h = Math.max(80, Math.ceil(size.height || 200));

    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const edgeColor = activeTheme?.muted || (isDark ? '#546888' : '#8b9bb4');
    const branchFill = activeTheme?.accentSoft || (isDark ? '#1e2d48' : '#edf2ff');
    const branchStroke = activeTheme?.accent || (isDark ? '#5875d8' : '#7b93ee');
    const leafFill = activeTheme?.surface || (isDark ? '#172132' : '#ffffff');
    const leafStroke = activeTheme?.line || (isDark ? '#2e415e' : '#d2dce9');
    const textColor = activeTheme?.ink || (isDark ? '#eaf0fb' : '#1e2c44');
    const rootFill = activeTheme?.accent || '#4460dc';
    const rootInk = activeTheme?.accentInk || '#ffffff';

    for (const e of graph.edges()) {
      const v = graph.node(e.v);
      const u = graph.node(e.w);
      const x1 = v.x + v.width / 2;
      const y1 = v.y;
      const x2 = u.x - u.width / 2;
      const y2 = u.y;
      const mx = (x1 + x2) / 2;
      svgNode(
        'path',
        {
          d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
          fill: 'none',
          stroke: edgeColor,
          'stroke-width': v.depth === 0 ? 2 : 1.5,
          'stroke-linecap': 'round',
        },
        svg,
      );
    }

    const detail = element('div');
    detail.className = 'xmind-detail is-hidden';

    for (const id of graph.nodes()) {
      const n = graph.node(id);
      const isRoot = n.depth === 0;
      const isBranch = n.depth === 1;
      const grp = svgNode('g', { style: 'cursor:pointer' }, svg);
      svgNode(
        'rect',
        {
          x: n.x - n.width / 2,
          y: n.y - n.height / 2,
          width: n.width,
          height: n.height,
          rx: isRoot ? 10 : 8,
          fill: isRoot ? rootFill : isBranch ? branchFill : leafFill,
          stroke: isRoot ? rootFill : isBranch ? branchStroke : leafStroke,
          'stroke-width': isRoot ? 0 : 1.2,
        },
        grp,
      );
      svgNode(
        'text',
        {
          x: n.x,
          y: n.y + 4.5,
          'text-anchor': 'middle',
          fill: isRoot ? rootInk : textColor,
          'font-family': 'system-ui, -apple-system, sans-serif',
          'font-size': isRoot ? 13.5 : 12.5,
          'font-weight': isRoot ? 700 : isBranch ? 600 : 500,
        },
        grp,
      ).textContent = n.label;

      grp.addEventListener('click', (ev) => {
        ev.stopPropagation();
        detail.replaceChildren();
        const head = element('div', null, detail);
        head.className = 'xmind-detail-head';
        element('strong', n.rawTitle, head);
        if (n.hasKids) {
          const toggleBtn = element('button', n.collapsed ? 'Expand branch' : 'Collapse branch', head);
          toggleBtn.type = 'button';
          toggleBtn.className = 'ui-button btn ghost ui-size-sm';
          toggleBtn.onclick = () => {
            if (collapsedKeys.has(n.pathKey)) collapsedKeys.delete(n.pathKey);
            else collapsedKeys.add(n.pathKey);
            show(activeIndex);
          };
        }
        if (n.labels.length) {
          const tags = element('div', null, detail);
          tags.className = 'xmind-tags';
          for (const lb of n.labels) element('span', lb, tags).className = 'xmind-tag';
        }
        if (n.noteText) element('p', n.noteText, detail).className = 'xmind-note';
        detail.classList.remove('is-hidden');
      });
    }

    const { viewport } = panZoomStage(svg, { maxFitScale: 1.5 });
    viewport.append(detail);
  }

  show(0);
  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      isDark = Boolean(event.data.dark);
      activeTheme = event.data.theme || null;
      show(activeIndex);
    }
  });
}
