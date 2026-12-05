import JSZip from 'jszip';
import { renderAsync } from 'docx-preview';
import { element, hostControls, searchInput } from './dom';

const svgNS = 'http://www.w3.org/2000/svg';
function icon(d) {
  const s = document.createElementNS(svgNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', '15');
  s.setAttribute('height', '15');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svgNS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}

const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function headingLevelFromName(name) {
  const v = String(name || '').trim().toLowerCase();
  const m = /^(?:heading|tiêu đề|titre|überschrift|encabezado)\s*([1-6])$/.exec(v);
  if (m) return Number(m[1]);
  if (v === 'title') return 1;
  if (v === 'subtitle') return 2;
  return 0;
}

async function extractOoxmlHeadings(bytes) {
  try {
    const zip = await JSZip.loadAsync(bytes);
    const stylesXml = await zip.file('word/styles.xml')?.async('string');
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (!docXml) return [];

    const parser = new DOMParser();
    const styleDefs = new Map();
    if (stylesXml) {
      const sDoc = parser.parseFromString(stylesXml, 'application/xml');
      for (const st of sDoc.getElementsByTagName('*')) {
        if (st.localName !== 'style') continue;
        const id = st.getAttribute('w:styleId') || st.getAttribute('styleId');
        const type = st.getAttribute('w:type') || st.getAttribute('type');
        if (!id || (type && type !== 'paragraph')) continue;
        let name = '';
        let basedOn = '';
        let outlineLvl = -1;
        for (const child of st.children) {
          if (child.localName === 'name') name = child.getAttribute('w:val') || child.getAttribute('val') || '';
          if (child.localName === 'basedOn') basedOn = child.getAttribute('w:val') || child.getAttribute('val') || '';
          if (child.localName === 'pPr') {
            for (const pChild of child.children) {
              if (pChild.localName === 'outlineLvl') {
                const raw = Number(pChild.getAttribute('w:val') ?? pChild.getAttribute('val'));
                if (Number.isInteger(raw) && raw >= 0 && raw <= 5) outlineLvl = raw + 1;
              }
            }
          }
        }
        styleDefs.set(id, { name, basedOn, outlineLvl });
      }
    }

    const resolveLevel = (styleId, seen = new Set()) => {
      if (!styleId || seen.has(styleId)) return 0;
      seen.add(styleId);
      const fromId = headingLevelFromName(styleId.replace(/([a-z])([1-6])$/i, '$1 $2'));
      const def = styleDefs.get(styleId);
      if (!def) return fromId;
      if (def.outlineLvl > 0) return def.outlineLvl;
      const fromName = headingLevelFromName(def.name);
      if (fromName > 0) return fromName;
      if (fromId > 0) return fromId;
      return def.basedOn ? resolveLevel(def.basedOn, seen) : 0;
    };

    const dDoc = parser.parseFromString(docXml, 'application/xml');
    const result = [];
    for (const p of dDoc.getElementsByTagName('*')) {
      if (p.localName !== 'p') continue;
      let styleId = '';
      let directLevel = 0;
      for (const child of p.children) {
        if (child.localName !== 'pPr') continue;
        for (const pChild of child.children) {
          if (pChild.localName === 'pStyle') styleId = pChild.getAttribute('w:val') || pChild.getAttribute('val') || '';
          if (pChild.localName === 'outlineLvl') {
            const raw = Number(pChild.getAttribute('w:val') ?? pChild.getAttribute('val'));
            if (Number.isInteger(raw) && raw >= 0 && raw <= 5) directLevel = raw + 1;
          }
        }
      }
      const level = directLevel || resolveLevel(styleId);
      if (!level) continue;
      let text = '';
      for (const node of p.getElementsByTagName('*')) {
        if (node.localName === 't') text += node.textContent || '';
        else if (node.localName === 'tab') text += ' ';
      }
      const clean = normText(text);
      if (clean) result.push({ level, text: clean });
    }
    return result;
  } catch {
    return [];
  }
}

function collectDomHeadings(container, ooxmlHeadings) {
  const headings = [];
  let cursor = 0;
  const candidates = container.querySelectorAll('section.docx h1, section.docx h2, section.docx h3, section.docx h4, section.docx h5, section.docx h6, section.docx p');
  for (const el of candidates) {
    const title = normText(el.textContent);
    if (!title) continue;
    let level = 0;
    const tagMatch = /^H([1-6])$/.exec(el.tagName);
    if (tagMatch) level = Number(tagMatch[1]);
    if (!level) {
      const clsMatch = /(?:^|[\s_-])(?:heading|title)[-_ ]?([1-6])?(?:$|[\s_-])/i.exec(el.className || '');
      if (clsMatch) level = clsMatch[1] ? Number(clsMatch[1]) : 1;
    }
    if (!level && cursor < ooxmlHeadings.length) {
      for (let look = cursor; look < Math.min(cursor + 4, ooxmlHeadings.length); look++) {
        if (ooxmlHeadings[look].text === title) {
          level = ooxmlHeadings[look].level;
          cursor = look + 1;
          break;
        }
      }
    }
    if (level > 0) {
      const id = 'docx-h-' + headings.length;
      el.dataset.docxHeading = id;
      headings.push({ id, level: Math.min(6, Math.max(1, level)), title, el });
    }
  }
  return headings;
}

function clearHighlights(root) {
  for (const mark of [...root.querySelectorAll('mark.docx-hit')]) {
    const parent = mark.parentNode;
    if (!parent) continue;
    parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
    parent.normalize();
  }
}

function highlightText(root, term) {
  clearHighlights(root);
  const q = term.trim().toLowerCase();
  if (!q) return [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) {
    if (!n.nodeValue || !n.nodeValue.trim()) continue;
    const p = n.parentElement;
    if (!p || p.closest('style,script')) continue;
    nodes.push(n);
  }
  const hits = [];
  for (const node of nodes) {
    let cur = node;
    let guard = 0;
    while (cur && guard++ < 50) {
      const idx = cur.nodeValue.toLowerCase().indexOf(q);
      if (idx < 0) break;
      const mid = cur.splitText(idx);
      const rest = mid.splitText(q.length);
      const mark = document.createElement('mark');
      mark.className = 'docx-hit';
      mark.textContent = mid.nodeValue;
      mid.parentNode.replaceChild(mark, mid);
      hits.push(mark);
      cur = rest;
    }
  }
  return hits;
}

export async function render({ bytes }) {
  document.body.classList.add('viewer-bleed');
  const shell = element('div');
  shell.className = 'docx-shell';

  const bar = element('div', null, shell);
  bar.className = 'viewer-toolbar docx-toolbar';

  const findInput = searchInput('Find in document', bar);
  const prevHit = element('button', null, bar);
  prevHit.className = 'ui-button ui-icon-button';
  prevHit.setAttribute('aria-label', 'Previous match');
  prevHit.append(icon('M15 18l-6-6 6-6'));
  const hitStatus = element('span', '0', bar);
  hitStatus.className = 'docx-status';
  const nextHit = element('button', null, bar);
  nextHit.className = 'ui-button ui-icon-button';
  nextHit.setAttribute('aria-label', 'Next match');
  nextHit.append(icon('M9 18l6-6-6-6'));

  const zoomGroup = element('div', null, bar);
  zoomGroup.className = 'docx-zoom-group';
  const zoomOut = element('button', '−', zoomGroup);
  zoomOut.className = 'ui-button ui-icon-button';
  zoomOut.setAttribute('aria-label', 'Zoom out');
  const zoomFit = element('button', 'Fit', zoomGroup);
  zoomFit.className = 'ui-button btn ghost ui-size-sm';
  zoomFit.setAttribute('aria-label', 'Fit width');
  const zoomIn = element('button', '+', zoomGroup);
  zoomIn.className = 'ui-button ui-icon-button';
  zoomIn.setAttribute('aria-label', 'Zoom in');

  const statsEl = element('span', '', bar);
  statsEl.className = 'docx-stats';

  const workspace = element('div', null, shell);
  workspace.className = 'docx-workspace';

  const outline = element('aside', null, workspace);
  outline.className = 'docx-outline';
  outline.setAttribute('aria-label', 'Document headings');
  const outlineHead = element('div', 'Headings', outline);
  outlineHead.className = 'docx-outline-head';
  const outlineList = element('nav', null, outline);
  outlineList.className = 'docx-outline-list';

  const main = element('div', null, workspace);
  main.className = 'docx-main';
  const stage = element('div', null, main);
  stage.className = 'docx-stage';

  const [ooxmlHeadings] = await Promise.all([
    extractOoxmlHeadings(bytes),
    renderAsync(bytes, stage, undefined, { useBase64URL: true, renderAltChunks: false }),
  ]);

  const headings = collectDomHeadings(stage, ooxmlHeadings);
  const pages = [...stage.querySelectorAll('section.docx')];
  const words = normText(stage.textContent).split(/\s+/).filter(Boolean).length;
  statsEl.textContent = `${pages.length || 1}p · ${headings.length}h · ${words}w`;

  let outlineOpen = headings.length > 0 && (document.documentElement.clientWidth || innerWidth) >= 680;
  let activeHeadingId = headings[0]?.id || '';
  let currentPage = 0;
  let zoomScale = 1;
  let fitMode = false;

  const outlineButtons = new Map();
  if (headings.length) {
    for (const h of headings) {
      const btn = element('button', h.title, outlineList);
      btn.type = 'button';
      btn.className = `docx-outline-item is-h${h.level}`;
      btn.style.paddingLeft = `${10 + (h.level - 1) * 12}px`;
      btn.title = h.title;
      btn.onclick = () => jumpToHeading(h.id);
      outlineButtons.set(h.id, btn);
    }
  } else {
    const empty = element('p', 'No headings found.', outlineList);
    empty.className = 'docx-outline-empty';
  }

  function applyOutlineVisibility() {
    outline.classList.toggle('is-hidden', !outlineOpen);
  }

  function applyZoom(nextScale, isFit = false) {
    zoomScale = Math.min(2, Math.max(0.45, nextScale));
    fitMode = isFit;
    stage.style.zoom = String(zoomScale);
    zoomFit.textContent = isFit ? 'Fit' : `${Math.round(zoomScale * 100)}%`;
  }

  function computeFitScale() {
    const first = pages[0];
    const nat = first?.offsetWidth || 794;
    const avail = Math.max(220, main.clientWidth - 40);
    return Math.min(1.25, Math.max(0.45, avail / nat));
  }

  function updateActiveOutline() {
    for (const [id, btn] of outlineButtons) {
      btn.classList.toggle('is-active', id === activeHeadingId);
    }
  }

  function syncHost() {
    const totalPages = Math.max(1, pages.length);
    const select = headings.length
      ? {
          label: 'Heading',
          value: activeHeadingId || headings[0].id,
          options: headings.map((h) => ({
            value: h.id,
            label: `${'  '.repeat(h.level - 1)}${h.level > 1 ? '↳ ' : ''}${h.title}`,
          })),
        }
      : null;
    hostControls({
      select,
      nav:
        totalPages > 1
          ? {
              prevDisabled: currentPage <= 0,
              nextDisabled: currentPage >= totalPages - 1,
              status: `Page ${currentPage + 1} / ${totalPages}`,
            }
          : null,
      actions: [
        { id: 'outline', label: `Headings (${headings.length})`, pressed: outlineOpen },
      ],
      onSelect: (id) => jumpToHeading(id),
      onNav: (delta) => jumpToPage(currentPage + delta),
      onAction: (id) => {
        if (id === 'outline') {
          outlineOpen = !outlineOpen;
          applyOutlineVisibility();
          syncHost();
          if (fitMode) requestAnimationFrame(() => applyZoom(computeFitScale(), true));
        }
      },
    });
  }

  function jumpToHeading(id) {
    const target = headings.find((h) => h.id === id);
    if (!target) return;
    activeHeadingId = target.id;
    updateActiveOutline();
    target.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    syncHost();
  }

  function jumpToPage(idx) {
    const clamped = Math.min(Math.max(0, idx), Math.max(0, pages.length - 1));
    currentPage = clamped;
    pages[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    syncHost();
  }

  let hits = [];
  let hitIdx = -1;
  function updateHitState() {
    hits.forEach((m, i) => m.classList.toggle('is-current', i === hitIdx));
    hitStatus.textContent = hits.length ? `${hitIdx + 1}/${hits.length}` : '0';
    prevHit.disabled = hits.length === 0;
    nextHit.disabled = hits.length === 0;
    if (hitIdx >= 0 && hits[hitIdx]) {
      hits[hitIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  findInput.oninput = () => {
    hits = highlightText(stage, findInput.value);
    hitIdx = hits.length ? 0 : -1;
    updateHitState();
  };
  prevHit.onclick = () => {
    if (!hits.length) return;
    hitIdx = (hitIdx - 1 + hits.length) % hits.length;
    updateHitState();
  };
  nextHit.onclick = () => {
    if (!hits.length) return;
    hitIdx = (hitIdx + 1) % hits.length;
    updateHitState();
  };
  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && hits.length) {
      e.preventDefault();
      hitIdx = e.shiftKey ? (hitIdx - 1 + hits.length) % hits.length : (hitIdx + 1) % hits.length;
      updateHitState();
    }
  });
  updateHitState();

  zoomOut.onclick = () => applyZoom(zoomScale - 0.15, false);
  zoomIn.onclick = () => applyZoom(zoomScale + 0.15, false);
  zoomFit.onclick = () => applyZoom(computeFitScale(), true);

  let scrollTimer = 0;
  main.addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const top = main.getBoundingClientRect().top + 28;
      if (pages.length) {
        let best = 0;
        let bestDist = Infinity;
        pages.forEach((p, idx) => {
          const dist = Math.abs(p.getBoundingClientRect().top - top);
          if (dist < bestDist) {
            bestDist = dist;
            best = idx;
          }
        });
        currentPage = best;
      }
      if (headings.length) {
        let passed = headings[0].id;
        for (const h of headings) {
          if (h.el.getBoundingClientRect().top <= top + 24) passed = h.id;
        }
        activeHeadingId = passed;
        updateActiveOutline();
      }
      syncHost();
    }, 80);
  });

  new ResizeObserver(() => {
    if (fitMode) applyZoom(computeFitScale(), true);
  }).observe(main);

  applyOutlineVisibility();
  updateActiveOutline();
  if ((pages[0]?.offsetWidth || 0) > main.clientWidth - 28) {
    applyZoom(computeFitScale(), true);
  } else {
    applyZoom(1, false);
  }
  syncHost();
}
