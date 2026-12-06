const svgNS = 'http://www.w3.org/2000/svg';
function svgIcon(d, size = 16) {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

let selectHandler = null;
let navHandler = null;
let actionHandler = null;
let zoomHandlers = null;
let listening = false;
function ensureControlListener() {
  if (listening) return;
  listening = true;
  addEventListener('message', (event) => {
    if (event.source !== parent) return;
    if (event.data?.action === 'select' && selectHandler) selectHandler(event.data.value);
    if (event.data?.action === 'nav' && navHandler) navHandler(Number(event.data.delta || 0));
    if (event.data?.action === 'subbarAction' && actionHandler) actionHandler(event.data.id);
    if (event.data?.action === 'zoomIn' && zoomHandlers?.onZoomIn) zoomHandlers.onZoomIn();
    if (event.data?.action === 'zoomOut' && zoomHandlers?.onZoomOut) zoomHandlers.onZoomOut();
    if (event.data?.action === 'zoomReset' && zoomHandlers?.onReset) zoomHandlers.onReset();
  });
}
export function bindHostZoom(handlers) {
  window.__atlasHasOwnZoom = true;
  ensureControlListener();
  zoomHandlers = handlers;
}
export function emitZoomState(scale, min = 0.1, max = 5) {
  parent.postMessage({ action: 'zoomState', scale, min, max }, '*');
}
export function enableMiddlePan(el, onPan) {
  let drag = null;
  let spaceHeld = false;
  const isPanKey = (e) => e.button === 1 || (e.button === 0 && (e.altKey || spaceHeld));
  addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      spaceHeld = true;
    }
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space') spaceHeld = false;
  });
  addEventListener('blur', () => {
    spaceHeld = false;
    drag = null;
    el.classList.remove('is-dragging');
  });
  el.addEventListener(
    'mousedown',
    (e) => {
      if (!isPanKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      drag = { x: e.clientX, y: e.clientY };
      el.classList.add('is-dragging');
    },
    { capture: true, passive: false },
  );
  el.addEventListener(
    'auxclick',
    (e) => {
      if (e.button === 1) e.preventDefault();
    },
    { capture: true, passive: false },
  );
  el.addEventListener(
    'click',
    (e) => {
      if (e.button === 1) e.preventDefault();
    },
    { capture: true, passive: false },
  );
  addEventListener(
    'mousemove',
    (e) => {
      if (!drag) return;
      if (e.buttons === 0) {
        drag = null;
        el.classList.remove('is-dragging');
        return;
      }
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag = { x: e.clientX, y: e.clientY };
      if (onPan) onPan(dx, dy);
      else {
        el.scrollLeft -= dx;
        el.scrollTop -= dy;
      }
    },
    true,
  );
  addEventListener(
    'mouseup',
    () => {
      if (!drag) return;
      drag = null;
      el.classList.remove('is-dragging');
    },
    true,
  );
}
export function hostControls({
  select = null,
  nav = null,
  actions = null,
  onSelect = null,
  onNav = null,
  onAction = null,
}) {
  ensureControlListener();
  selectHandler = onSelect;
  navHandler = onNav;
  actionHandler = onAction;
  parent.postMessage({ action: 'controls', select, nav, actions }, '*');
}
export function element(tag, text, parent = document.body) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = String(text);
  parent.append(node);
  return node;
}
export function toolbar(parent = document.body) {
  const bar = element('div', null, parent);
  bar.className = 'viewer-toolbar';
  return bar;
}
export function scrollShell(parent = document.body) {
  document.body.classList.add('viewer-bleed');
  const shell = element('div', null, parent);
  shell.className = 'viewer-shell';
  const bar = toolbar(shell);
  const body = element('div', null, shell);
  body.className = 'viewer-scroll';
  return { shell, bar, body };
}
function searchIcon(size = 16) {
  const icon = svgIcon('M21 21l-4.35-4.35', size);
  const circle = document.createElementNS(svgNS, 'circle');
  circle.setAttribute('cx', '11');
  circle.setAttribute('cy', '11');
  circle.setAttribute('r', '7');
  icon.append(circle);
  return icon;
}
export function searchInput(placeholder, parent) {
  const wrap = element('label', null, parent);
  wrap.className = 'ui-search-box';
  wrap.append(searchIcon(16));
  const input = element('input', null, wrap);
  input.type = 'search';
  input.placeholder = placeholder;
  input.setAttribute('aria-label', placeholder);
  return input;
}
function compareCells(a, b) {
  const sa = String(a ?? '').trim();
  const sb = String(b ?? '').trim();
  if (sa === '' && sb === '') return 0;
  if (sa === '') return 1;
  if (sb === '') return -1;
  const na = Number(sa.replace(/,/g, ''));
  const nb = Number(sb.replace(/,/g, ''));
  if (!Number.isNaN(na) && !Number.isNaN(nb) && /^[-+]?[\d,.]+$/.test(sa) && /^[-+]?[\d,.]+$/.test(sb)) {
    return na - nb;
  }
  return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function grid(columns, load, host, opts = {}) {
  const layout =
    host && 'bar' in host && 'body' in host
      ? host
      : host
        ? { bar: host, body: document.body }
        : scrollShell();
  const filter = searchInput('Filter rows', layout.bar);

  const countBadge = element('span', '', layout.bar);
  countBadge.className = 'viewer-grid-count';

  let statsOpen = false;
  const statsBtn = element('button', 'Stats', layout.bar);
  statsBtn.className = 'ui-button btn ghost ui-size-sm';
  statsBtn.setAttribute('aria-pressed', 'false');

  const copyCsvBtn = element('button', 'Copy CSV', layout.bar);
  copyCsvBtn.className = 'ui-button btn ghost ui-size-sm';

  const pager = element('div', null, layout.bar);
  pager.className = 'viewer-pager';
  const back = element('button', null, pager);
  back.className = 'ui-button ui-icon-button';
  back.setAttribute('aria-label', 'Previous page');
  back.append(svgIcon('M15 18l-6-6 6-6', 16));
  const status = element('span', null, pager);
  const next = element('button', null, pager);
  next.className = 'ui-button ui-icon-button';
  next.setAttribute('aria-label', 'Next page');
  next.append(svgIcon('M9 18l6-6-6-6', 16));

  const formulaBar = element('div', '', layout.body);
  formulaBar.className = 'viewer-formula-bar is-hidden';

  const statsPanel = element('div', null, layout.body);
  statsPanel.className = 'viewer-stats-drawer is-hidden';

  const wrap = element('div', null, layout.body);
  wrap.className = 'viewer-table-wrap';
  const table = element('table', null, wrap);
  let page = 0,
    turn = 0,
    sort = null,
    lastSlice = [];

  function renderStats(rows) {
    statsPanel.replaceChildren();
    if (!statsOpen) {
      statsPanel.classList.add('is-hidden');
      return;
    }
    statsPanel.classList.remove('is-hidden');
    const summaryGrid = element('div', null, statsPanel);
    summaryGrid.className = 'viewer-stats-grid';
    columns.forEach((col, cIdx) => {
      const nums = [];
      const uniq = new Set();
      let nonEmpty = 0;
      for (const r of rows) {
        const raw = r[cIdx];
        const s = String(raw ?? '').trim();
        if (s !== '') {
          nonEmpty++;
          uniq.add(s);
          const n = Number(s.replace(/,/g, ''));
          if (!Number.isNaN(n) && /^[-+]?[\d,.]+$/.test(s)) nums.push(n);
        }
      }
      const card = element('div', null, summaryGrid);
      card.className = 'viewer-stat-card';
      element('strong', col || `Col ${cIdx + 1}`, card);
      if (nums.length && nums.length >= nonEmpty * 0.5) {
        const sum = nums.reduce((a, b) => a + b, 0);
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        const avg = sum / nums.length;
        element(
          'span',
          `Sum ${sum.toLocaleString(undefined, { maximumFractionDigits: 2 })} · Avg ${avg.toLocaleString(undefined, { maximumFractionDigits: 2 })} · ${min}..${max}`,
          card,
        );
      } else {
        element('span', `${nonEmpty} filled · ${uniq.size} unique`, card);
      }
    });
  }

  async function refresh() {
    const current = ++turn;
    try {
      const result = await load(page * 100, 101, filter.value, sort);
      if (current !== turn) return;
      const rows = Array.isArray(result) ? result : result.rows || [];
      const totalRows = Array.isArray(result) ? opts.totalRows : result.total;
      lastSlice = rows.slice(0, 100);
      table.replaceChildren();
      const head = table.createTHead().insertRow();
      columns.forEach((col, colIdx) => {
        const th = element('th', null, head);
        if (opts.sortable !== false) {
          const btn = element('button', null, th);
          btn.type = 'button';
          btn.className = 'viewer-sort-btn';
          element('span', col, btn);
          const ind = element(
            'span',
            sort?.col === colIdx ? (sort.dir === 'asc' ? '↑' : '↓') : '↕',
            btn,
          );
          ind.className = sort?.col === colIdx ? 'viewer-sort-ind is-active' : 'viewer-sort-ind';
          btn.onclick = () => {
            if (sort?.col === colIdx) {
              sort = sort.dir === 'asc' ? { col: colIdx, dir: 'desc' } : null;
            } else {
              sort = { col: colIdx, dir: 'asc' };
            }
            page = 0;
            void refresh();
          };
        } else {
          th.textContent = col;
        }
      });
      const body = table.createTBody();
      lastSlice.forEach((row, rIdx) => {
        const tr = body.insertRow();
        row.forEach((col, cIdx) => {
          const td = tr.insertCell();
          const textVal = String(col ?? '');
          td.textContent = textVal;
          const formula = opts.getFormula?.(rIdx, cIdx, row);
          if (formula) td.classList.add('has-formula');
          td.onclick = () => {
            if (formula) {
              formulaBar.textContent = `Formula: =${formula}`;
              formulaBar.classList.remove('is-hidden');
            } else if (textVal) {
              formulaBar.textContent = `Cell: ${textVal}`;
              formulaBar.classList.remove('is-hidden');
            }
            navigator.clipboard?.writeText(textVal).catch(() => {});
          };
        });
      });
      back.disabled = !page;
      next.disabled = rows.length <= 100;
      status.textContent = String(page + 1);
      countBadge.textContent =
        typeof totalRows === 'number'
          ? `${totalRows.toLocaleString()} rows · ${columns.length} cols`
          : `${lastSlice.length}${rows.length > 100 ? '+' : ''} rows · ${columns.length} cols`;
      renderStats(lastSlice);
    } catch (error) {
      status.textContent = error.message;
    }
  }
  back.onclick = () => {
    page--;
    refresh();
  };
  next.onclick = () => {
    page++;
    refresh();
  };
  filter.oninput = () => {
    page = 0;
    refresh();
  };
  statsBtn.onclick = () => {
    statsOpen = !statsOpen;
    statsBtn.setAttribute('aria-pressed', String(statsOpen));
    statsBtn.classList.toggle('is-active', statsOpen);
    renderStats(lastSlice);
  };
  copyCsvBtn.onclick = async () => {
    const lines = [columns.map(csvEscape).join(','), ...lastSlice.map((r) => r.map(csvEscape).join(','))];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      copyCsvBtn.textContent = 'Copied CSV';
      setTimeout(() => (copyCsvBtn.textContent = 'Copy CSV'), 1400);
    } catch {}
  };
  refresh();
}
export function rowGrid(rows, bar, opts = {}) {
  const [columns = [], ...data] = rows;
  grid(
    columns,
    (offset, count, term, sort) => {
      const q = term.trim().toLowerCase();
      let filtered = data
        .map((row, idx) => ({ row, idx }))
        .filter(({ row }) => !q || row.some((v) => String(v ?? '').toLowerCase().includes(q)));
      if (sort) {
        const dir = sort.dir === 'desc' ? -1 : 1;
        filtered = [...filtered].sort((a, b) => compareCells(a.row[sort.col], b.row[sort.col]) * dir);
      }
      return {
        rows: filtered.slice(offset, offset + count).map((item) => item.row),
        total: filtered.length,
      };
    },
    bar,
    opts,
  );
}
export function tree(value, parent = document.body, depth = 0) {
  if (value === null || typeof value !== 'object') {
    element('span', String(value), parent);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (child !== null && typeof child === 'object') {
      const details = element('details', null, parent);
      element('summary', key, details);
      const show = () => {
        if (details.childElementCount === 1) tree(child, details, depth + 1);
      };
      details.ontoggle = () => {
        if (details.open) show();
      };
      if (depth < 1) {
        details.open = true;
        show();
      }
    } else element('div', key + ' · ' + String(child), parent);
  }
}
export function xml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('Invalid XML');
  return doc;
}

export function panZoomStage(node, options = {}) {
  document.body.classList.add('viewer-bleed');
  const shell = element('div');
  shell.className = 'viewer-stage-shell';

  let bar = options.bar || null;
  if (bar) shell.append(bar);

  const viewport = element('div', null, shell);
  viewport.className = 'viewer-stage-viewport';

  const zoomBar = element('div', null, viewport);
  zoomBar.className = 'viewer-zoom-bar';
  const findBtn = element('button', null, zoomBar);
  findBtn.setAttribute('aria-label', 'Find node');
  findBtn.append(searchIcon(14));
  const findBox = element('input', null, zoomBar);
  findBox.type = 'search';
  findBox.placeholder = 'Find';
  findBox.setAttribute('aria-label', 'Find node');
  findBox.className = 'viewer-zoom-find is-hidden';

  const content = element('div', null, viewport);
  content.className = 'viewer-stage-content';
  content.append(node);

  let scale = 1,
    tx = 0,
    ty = 0,
    natW = 1,
    natH = 1,
    fitLocked = true;

  function apply() {
    content.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    emitZoomState(scale, 0.1, 5);
  }

  function measure() {
    const svg = node.tagName?.toLowerCase() === 'svg' ? node : node.querySelector?.('svg');
    if (svg) {
      const vb = svg.viewBox?.baseVal;
      let w = vb?.width || Number(svg.getAttribute('width')) || 0;
      let h = vb?.height || Number(svg.getAttribute('height')) || 0;
      if (!(w > 1 && h > 1)) {
        try {
          const box = svg.getBBox();
          if (box.width > 1 && box.height > 1) {
            w = box.width;
            h = box.height;
          }
        } catch {}
      }
      if (w > 1 && h > 1) {
        svg.setAttribute('width', String(w));
        svg.setAttribute('height', String(h));
        svg.style.width = w + 'px';
        svg.style.height = h + 'px';
        svg.style.maxWidth = 'none';
        natW = w;
        natH = h;
        return;
      }
    }
    natW = Math.max(1, content.scrollWidth || content.offsetWidth || 400);
    natH = Math.max(1, content.scrollHeight || content.offsetHeight || 240);
  }

  function fit() {
    measure();
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    if (vw < 16 || vh < 16) return;
    const pad = 48;
    const maxScale = options.maxFitScale ?? 1.4;
    scale = Math.min(maxScale, Math.max(0.1, Math.min((vw - pad) / natW, (vh - pad) / natH)));
    tx = (vw - natW * scale) / 2;
    ty = (vh - natH * scale) / 2;
    fitLocked = true;
    apply();
  }

  function zoomAt(factor, anchor) {
    const pt = anchor || { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
    const next = Math.min(5, Math.max(0.1, scale * factor));
    const ratio = next / scale;
    scale = next;
    tx = pt.x - (pt.x - tx) * ratio;
    ty = pt.y - (pt.y - ty) * ratio;
    fitLocked = false;
    apply();
  }

  bindHostZoom({
    onZoomOut: () => zoomAt(1 / 1.2),
    onZoomIn: () => zoomAt(1.2),
    onReset: () => fit(),
  });

  findBtn.onclick = () => {
    const hidden = findBox.classList.toggle('is-hidden');
    if (!hidden) findBox.focus();
    else {
      findBox.value = '';
      clearNodeSearch();
    }
  };

  function clearNodeSearch() {
    node.querySelectorAll('.svg-search-hit').forEach((el) => el.classList.remove('svg-search-hit'));
  }

  let matchIdx = 0;
  function runNodeSearch(advance = false) {
    clearNodeSearch();
    const q = findBox.value.trim().toLowerCase();
    if (!q) return;
    const els = [...node.querySelectorAll('text, tspan, foreignObject')].filter((el) =>
      (el.textContent || '').toLowerCase().includes(q),
    );
    if (!els.length) return;
    const targets = [];
    for (const el of els) {
      const box = el.closest('g') || el;
      if (!targets.includes(box)) targets.push(box);
    }
    targets.forEach((t) => t.classList.add('svg-search-hit'));
    matchIdx = advance ? (matchIdx + 1) % targets.length : 0;
    const hit = targets[matchIdx];
    const r = hit.getBoundingClientRect();
    const vr = viewport.getBoundingClientRect();
    fitLocked = false;
    tx += vr.left + vr.width / 2 - (r.left + r.width / 2);
    ty += vr.top + vr.height / 2 - (r.top + r.height / 2);
    apply();
  }

  findBox.oninput = () => runNodeSearch(false);
  findBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runNodeSearch(true);
    } else if (e.key === 'Escape') {
      findBox.classList.add('is-hidden');
      findBox.value = '';
      clearNodeSearch();
    }
  });

  addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === '=' || e.key === '+') zoomAt(1.2);
    else if (e.key === '-') zoomAt(1 / 1.2);
    else if (e.key === '0') fit();
  });

  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    },
    { passive: false },
  );

  let drag = null;
  let spaceHeld = false;
  addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      spaceHeld = true;
    }
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space') spaceHeld = false;
  });
  addEventListener('blur', () => {
    spaceHeld = false;
    drag = null;
    viewport.classList.remove('is-dragging');
  });
  viewport.addEventListener(
    'mousedown',
    (e) => {
      if ((e.button !== 0 && e.button !== 1) || e.target.closest('.viewer-zoom-bar')) return;
      if (e.button === 1 || e.altKey || spaceHeld) e.preventDefault();
      fitLocked = false;
      drag = { px: e.clientX, py: e.clientY, x: tx, y: ty };
      viewport.classList.add('is-dragging');
    },
    { capture: true, passive: false },
  );
  viewport.addEventListener(
    'auxclick',
    (e) => {
      if (e.button === 1) e.preventDefault();
    },
    { capture: true, passive: false },
  );
  addEventListener(
    'mousemove',
    (e) => {
      if (!drag) return;
      if (e.buttons === 0) {
        drag = null;
        viewport.classList.remove('is-dragging');
        return;
      }
      tx = drag.x + (e.clientX - drag.px);
      ty = drag.y + (e.clientY - drag.py);
      apply();
    },
    true,
  );
  addEventListener(
    'mouseup',
    () => {
      if (!drag) return;
      drag = null;
      viewport.classList.remove('is-dragging');
    },
    true,
  );

  const ro = new ResizeObserver(() => {
    if (fitLocked) fit();
  });
  ro.observe(viewport);
  requestAnimationFrame(fit);

  return { shell, viewport, content, fit };
}
