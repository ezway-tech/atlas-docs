import { parse } from 'yaml';
import { element, hostControls, rowGrid, scrollShell, searchInput, xml } from './dom';

const svgNS = 'http://www.w3.org/2000/svg';
function chevronIcon() {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('tree-chevron');
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', 'M6 4l4 4-4 4');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function renderLeafValue(val, parent) {
  const span = element('span', null, parent);
  if (val === null) {
    span.className = 'tree-null';
    span.textContent = 'null';
  } else if (typeof val === 'boolean') {
    span.className = 'tree-bool';
    span.textContent = String(val);
  } else if (typeof val === 'number') {
    span.className = 'tree-num';
    span.textContent = String(val);
  } else if (typeof val === 'string') {
    span.className = 'tree-str';
    span.textContent = JSON.stringify(val);
  } else {
    span.textContent = String(val);
  }
}

function buildJsonTree(value, parent, depth = 0, filter = '', pathStr = '$', onSelect = null) {
  if (value === null || typeof value !== 'object') {
    const row = element('div', null, parent);
    row.className = 'tree-leaf';
    row.onclick = () => onSelect?.(pathStr, value);
    renderLeafValue(value, row);
    return;
  }
  const isArr = Array.isArray(value);
  const entries = isArr ? value.map((v, i) => [String(i), v]) : Object.entries(value);
  for (const [key, child] of entries) {
    const childPath = isArr
      ? `${pathStr}[${key}]`
      : /^[a-zA-Z_$][\w$]*$/.test(key)
        ? `${pathStr}.${key}`
        : `${pathStr}[${JSON.stringify(key)}]`;
    if (child !== null && typeof child === 'object') {
      const childArr = Array.isArray(child);
      const count = childArr ? child.length : Object.keys(child).length;
      const details = element('details', null, parent);
      details.className = 'tree-node';
      const summary = element('summary', null, details);
      summary.append(chevronIcon());
      element('span', key, summary).className = 'tree-key';
      element('span', childArr ? `[${count}]` : `{${count}}`, summary).className = 'tree-badge';
      summary.addEventListener('click', () => onSelect?.(childPath, child));
      const body = element('div', null, details);
      body.className = 'tree-children';
      const populate = () => {
        if (!body.childElementCount) buildJsonTree(child, body, depth + 1, filter, childPath, onSelect);
      };
      details.ontoggle = () => {
        if (details.open) populate();
      };
      if (filter || depth < 1) {
        details.open = true;
        populate();
      }
    } else {
      const row = element('div', null, parent);
      row.className = 'tree-leaf';
      row.onclick = () => onSelect?.(childPath, child);
      element('span', key, row).className = 'tree-key';
      element('span', ':', row).className = 'tree-punct';
      renderLeafValue(child, row);
    }
  }
}

function buildXmlTree(node, parent, depth = 0, filter = '', pathStr = '', onSelect = null) {
  if (node.nodeType === 3) {
    const text = node.textContent.trim();
    if (!text) return;
    const row = element('div', null, parent);
    row.className = 'tree-leaf';
    row.onclick = () => onSelect?.(pathStr || '/', text);
    element('span', text, row).className = 'tree-str';
    return;
  }
  if (node.nodeType !== 1) return;
  const curPath = `${pathStr}/${node.nodeName}`;
  const children = Array.from(node.childNodes).filter(
    (n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim()),
  );
  const attrs = Array.from(node.attributes || []);
  const singleText = children.length === 1 && children[0].nodeType === 3 ? children[0].textContent.trim() : null;

  const appendTag = (host) => {
    element('span', `<${node.nodeName}`, host).className = 'tree-tag';
    for (const a of attrs) {
      const attr = element('span', null, host);
      attr.className = 'tree-attr';
      element('span', ` ${a.name}=`, attr).className = 'tree-attr-name';
      element('span', `"${a.value}"`, attr).className = 'tree-str';
    }
    element('span', '>', host).className = 'tree-tag';
  };

  if (!children.length || singleText !== null) {
    const row = element('div', null, parent);
    row.className = 'tree-leaf';
    row.onclick = () => onSelect?.(curPath, singleText ?? node.outerHTML);
    appendTag(row);
    if (singleText !== null) element('span', singleText, row).className = 'tree-xml-text';
    element('span', `</${node.nodeName}>`, row).className = 'tree-tag';
    return;
  }

  const details = element('details', null, parent);
  details.className = 'tree-node';
  const summary = element('summary', null, details);
  summary.append(chevronIcon());
  appendTag(summary);
  element('span', `${children.length}`, summary).className = 'tree-badge';
  summary.addEventListener('click', () => onSelect?.(curPath, node.outerHTML));
  const body = element('div', null, details);
  body.className = 'tree-children';
  const populate = () => {
    if (!body.childElementCount) {
      for (const c of children) buildXmlTree(c, body, depth + 1, filter, curPath, onSelect);
    }
  };
  details.ontoggle = () => {
    if (details.open) populate();
  };
  if (filter || depth < 2) {
    details.open = true;
    populate();
  }
}

function applyFilter(root, term) {
  const q = term.trim().toLowerCase();
  if (!q) {
    root.querySelectorAll('.tree-hidden').forEach((el) => el.classList.remove('tree-hidden'));
    return;
  }
  function filterNode(el) {
    if (el.classList.contains('tree-leaf')) {
      const hit = el.textContent.toLowerCase().includes(q);
      el.classList.toggle('tree-hidden', !hit);
      return hit;
    }
    if (el.classList.contains('tree-node')) {
      el.open = true;
      const summaryHit = el.querySelector(':scope > summary')?.textContent.toLowerCase().includes(q) || false;
      const kids = el.querySelector(':scope > .tree-children');
      let childHit = false;
      if (kids) {
        if (summaryHit) {
          kids.querySelectorAll('.tree-hidden').forEach((n) => n.classList.remove('tree-hidden'));
          childHit = true;
        } else {
          for (const child of Array.from(kids.children)) {
            if (filterNode(child)) childHit = true;
          }
        }
      }
      const visible = summaryHit || childHit;
      el.classList.toggle('tree-hidden', !visible);
      return visible;
    }
    return true;
  }
  for (const child of Array.from(root.children)) filterNode(child);
}

export function render({ name, text }) {
  const isXml = /\.xml$/i.test(name);
  const parsed = isXml ? xml(text).documentElement : /\.ya?ml$/i.test(name) ? parse(text) : JSON.parse(text);
  const tabular =
    !isXml &&
    Array.isArray(parsed) &&
    parsed.length > 0 &&
    parsed.every((row) => row && typeof row === 'object' && !Array.isArray(row));
  let mode = 'tree';

  function syncUi() {
    if (!tabular) return;
    hostControls({
      actions: [
        { id: 'tree', label: 'Tree', pressed: mode === 'tree' },
        { id: 'table', label: 'Table', pressed: mode === 'table' },
      ],
      onAction: (id) => {
        if ((id === 'tree' || id === 'table') && id !== mode) {
          mode = id;
          renderView();
        }
      },
    });
  }

  function renderTable() {
    const cols = [];
    const seen = new Set();
    for (const row of parsed) {
      for (const k of Object.keys(row)) {
        if (!seen.has(k)) {
          seen.add(k);
          cols.push(k);
        }
      }
    }
    const matrix = [
      cols,
      ...parsed.map((row) =>
        cols.map((c) => {
          const v = row[c];
          return v !== null && typeof v === 'object' ? JSON.stringify(v) : v ?? '';
        }),
      ),
    ];
    const host = scrollShell();
    rowGrid(matrix, host);
  }

  function renderTree() {
    const { bar, body } = scrollShell();
    bar.classList.add('tree-toolbar');
    const search = searchInput('Filter keys or values', bar);

    const matchBadge = element('span', '', bar);
    matchBadge.className = 'tree-match-count';

    const expandAll = element('button', 'Expand all', bar);
    expandAll.className = 'ui-button btn ghost ui-size-sm';
    const collapseAll = element('button', 'Collapse all', bar);
    collapseAll.className = 'ui-button btn ghost ui-size-sm';

    const inspector = element('div', null, body);
    inspector.className = 'tree-inspector is-hidden';
    const pathEl = element('code', '', inspector);
    pathEl.className = 'tree-inspector-path';
    const copyPathBtn = element('button', 'Copy path', inspector);
    copyPathBtn.className = 'ui-button btn ghost ui-size-sm';
    const copyValBtn = element('button', 'Copy value', inspector);
    copyValBtn.className = 'ui-button btn ghost ui-size-sm';

    let selectedPath = '';
    let selectedValue = undefined;
    function selectNode(p, v) {
      selectedPath = p;
      selectedValue = v;
      pathEl.textContent = p;
      inspector.classList.remove('is-hidden');
    }

    copyPathBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(selectedPath);
        copyPathBtn.textContent = 'Copied';
        setTimeout(() => (copyPathBtn.textContent = 'Copy path'), 1200);
      } catch {}
    };
    copyValBtn.onclick = async () => {
      const txt =
        typeof selectedValue === 'string' ? selectedValue : JSON.stringify(selectedValue, null, 2);
      try {
        await navigator.clipboard.writeText(String(txt ?? ''));
        copyValBtn.textContent = 'Copied';
        setTimeout(() => (copyValBtn.textContent = 'Copy value'), 1200);
      } catch {}
    };

    const root = element('div', null, body);
    root.className = 'tree-root';

    function updateMatchBadge(q) {
      if (!q.trim()) {
        matchBadge.textContent = '';
        return;
      }
      const leaves = root.querySelectorAll('.tree-leaf:not(.tree-hidden)').length;
      matchBadge.textContent = `${leaves} matches`;
    }

    function rebuild(filterText = '') {
      root.replaceChildren();
      if (isXml) buildXmlTree(parsed, root, 0, filterText, '', selectNode);
      else buildJsonTree(parsed, root, 0, filterText, '$', selectNode);
      if (filterText) applyFilter(root, filterText);
      updateMatchBadge(filterText);
    }

    rebuild();

    expandAll.onclick = () => {
      rebuild(' ');
      root.querySelectorAll('.tree-hidden').forEach((el) => el.classList.remove('tree-hidden'));
      root.querySelectorAll('details').forEach((d) => (d.open = true));
      if (search.value) applyFilter(root, search.value);
      updateMatchBadge(search.value);
    };
    collapseAll.onclick = () => {
      root.querySelectorAll('details').forEach((d) => (d.open = false));
    };
    search.oninput = () => {
      if (search.value.trim()) rebuild(search.value);
      else rebuild('');
    };
  }

  function renderView() {
    document.body.replaceChildren();
    syncUi();
    if (mode === 'table' && tabular) renderTable();
    else renderTree();
  }

  renderView();
}
