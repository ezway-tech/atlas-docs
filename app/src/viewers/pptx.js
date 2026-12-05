import JSZip from 'jszip';
import { PPTXViewer } from 'pptxviewjs';
import { element, hostControls } from './dom';

const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function joinRelPath(baseFile, target) {
  if (!target) return '';
  if (target.startsWith('/')) return target.slice(1);
  const stack = baseFile.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

async function extractSlideMeta(bytes) {
  try {
    const zip = await JSZip.loadAsync(bytes);
    const parser = new DOMParser();
    const readXml = async (p) => {
      const txt = await zip.file(p)?.async('string');
      return txt ? parser.parseFromString(txt, 'application/xml') : null;
    };

    const presDoc = await readXml('ppt/presentation.xml');
    const presRelsDoc = await readXml('ppt/_rels/presentation.xml.rels');
    const relTargets = new Map();
    if (presRelsDoc) {
      for (const rel of presRelsDoc.getElementsByTagName('*')) {
        if (rel.localName === 'Relationship') {
          relTargets.set(rel.getAttribute('Id'), joinRelPath('ppt/presentation.xml', rel.getAttribute('Target')));
        }
      }
    }

    const slidePaths = [];
    if (presDoc) {
      for (const el of presDoc.getElementsByTagName('*')) {
        if (el.localName !== 'sldId') continue;
        const rId = el.getAttribute('r:id') || el.getAttribute('id');
        const p = relTargets.get(rId);
        if (p) slidePaths.push(p);
      }
    }
    if (!slidePaths.length) {
      for (const p of Object.keys(zip.files).sort()) {
        if (/^ppt\/slides\/slide\d+\.xml$/i.test(p)) slidePaths.push(p);
      }
    }

    const meta = [];
    for (const sPath of slidePaths) {
      const sDoc = await readXml(sPath);
      let title = '';
      const snippets = [];
      if (sDoc) {
        for (const sp of sDoc.getElementsByTagName('*')) {
          if (sp.localName !== 'sp') continue;
          let phType = '';
          for (const ph of sp.getElementsByTagName('*')) {
            if (ph.localName === 'ph') {
              phType = ph.getAttribute('type') || '';
              break;
            }
          }
          let txt = '';
          for (const t of sp.getElementsByTagName('*')) {
            if (t.localName === 't') txt += t.textContent || '';
          }
          const clean = normText(txt);
          if (!clean) continue;
          if (!title && (phType === 'title' || phType === 'ctrTitle')) title = clean;
          else if (phType !== 'sldNum') snippets.push(clean);
        }
        if (!title && snippets.length) title = snippets[0];
      }

      let notes = '';
      const baseName = sPath.split('/').pop();
      const sRelPath = `ppt/slides/_rels/${baseName}.rels`;
      const sRelDoc = await readXml(sRelPath);
      if (sRelDoc) {
        for (const rel of sRelDoc.getElementsByTagName('*')) {
          if (rel.localName !== 'Relationship') continue;
          if (!String(rel.getAttribute('Type') || '').endsWith('/notesSlide')) continue;
          const nPath = joinRelPath(sPath, rel.getAttribute('Target'));
          const nDoc = await readXml(nPath);
          if (!nDoc) break;
          const paras = [];
          for (const sp of nDoc.getElementsByTagName('*')) {
            if (sp.localName !== 'sp') continue;
            let phType = '';
            for (const ph of sp.getElementsByTagName('*')) {
              if (ph.localName === 'ph') {
                phType = ph.getAttribute('type') || '';
                break;
              }
            }
            if (phType === 'sldNum') continue;
            for (const p of sp.getElementsByTagName('*')) {
              if (p.localName !== 'p') continue;
              let line = '';
              for (const t of p.getElementsByTagName('*')) {
                if (t.localName === 't') line += t.textContent || '';
              }
              const cleanLine = normText(line);
              if (cleanLine) paras.push(cleanLine);
            }
          }
          notes = paras.join('\n');
          break;
        }
      }

      meta.push({
        title: title ? title.slice(0, 48) : '',
        snippet: snippets.slice(0, 2).join(' · ').slice(0, 120),
        notes,
      });
    }
    return meta;
  } catch {
    return [];
  }
}

export async function render({ bytes }) {
  document.body.classList.add('viewer-bleed');
  const rawBytes = bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer;

  const shell = element('div');
  shell.className = 'pptx-shell';

  const stage = element('div', null, shell);
  stage.className = 'pptx-stage';

  const frame = element('div', null, stage);
  frame.className = 'pptx-slide-frame';

  const canvas = element('canvas', null, frame);
  canvas.width = 1280;
  canvas.height = 720;

  const gridView = element('div', null, shell);
  gridView.className = 'pptx-grid is-hidden';

  const notesPane = element('div', null, shell);
  notesPane.className = 'pptx-notes is-hidden';
  const notesHead = element('div', 'Speaker notes', notesPane);
  notesHead.className = 'pptx-notes-head';
  const notesBody = element('div', '', notesPane);
  notesBody.className = 'pptx-notes-body';

  const viewer = new PPTXViewer({
    canvas,
    slideSizeMode: 'fit',
    backgroundColor: '#ffffff',
  });

  const [meta] = await Promise.all([extractSlideMeta(rawBytes), viewer.loadFile(rawBytes)]);
  const total = Math.max(1, viewer.getSlideCount());
  const options = Array.from({ length: total }, (_, i) => {
    const title = meta[i]?.title;
    return {
      value: String(i),
      label: title ? `${i + 1} · ${title}` : `Slide ${i + 1} / ${total}`,
    };
  });

  let busy = false;
  let gridOpen = false;
  let notesOpen = Boolean(meta.some((m) => m.notes));
  let thumbsRendered = false;

  const cards = [];
  for (let i = 0; i < total; i++) {
    const card = element('button', null, gridView);
    card.type = 'button';
    card.className = 'pptx-grid-card';
    const thumbWrap = element('div', null, card);
    thumbWrap.className = 'pptx-grid-thumb';
    const thumbCanvas = element('canvas', null, thumbWrap);
    thumbCanvas.width = 320;
    thumbCanvas.height = 180;
    const cap = element('div', null, card);
    cap.className = 'pptx-grid-caption';
    element('strong', `${i + 1}. ${meta[i]?.title || `Slide ${i + 1}`}`, cap);
    if (meta[i]?.snippet) element('span', meta[i].snippet, cap);
    card.onclick = () => {
      gridOpen = false;
      applyModes();
      void show(i);
    };
    cards.push({ card, thumbCanvas });
  }

  async function renderThumbnails() {
    if (thumbsRendered) return;
    thumbsRendered = true;
    try {
      const helperCanvas = document.createElement('canvas');
      helperCanvas.width = 320;
      helperCanvas.height = 180;
      const helper = new PPTXViewer({
        canvas: helperCanvas,
        slideSizeMode: 'fit',
        backgroundColor: '#ffffff',
      });
      await helper.loadFile(rawBytes);
      for (let i = 0; i < total; i++) {
        await helper.render(cards[i].thumbCanvas, { slideIndex: i, quality: 'low' });
      }
    } catch {}
  }

  function applyModes() {
    stage.classList.toggle('is-hidden', gridOpen);
    gridView.classList.toggle('is-hidden', !gridOpen);
    const curNotes = meta[viewer.getCurrentSlideIndex()]?.notes || '';
    notesBody.textContent = curNotes || 'No speaker notes for this slide.';
    notesPane.classList.toggle('is-hidden', gridOpen || !notesOpen);
    const activeIdx = viewer.getCurrentSlideIndex();
    cards.forEach(({ card }, i) => card.classList.toggle('is-active', i === activeIdx));
  }

  function syncUi() {
    const idx = viewer.getCurrentSlideIndex();
    const hasCurNotes = Boolean(meta[idx]?.notes);
    applyModes();
    hostControls({
      select: { label: 'Slide', value: String(idx), options },
      nav: {
        prevDisabled: idx <= 0,
        nextDisabled: idx >= total - 1,
        status: `${idx + 1} / ${total}`,
      },
      actions: [
        ...(total > 1 ? [{ id: 'grid', label: 'Grid', pressed: gridOpen }] : []),
        { id: 'notes', label: hasCurNotes ? 'Notes •' : 'Notes', pressed: notesOpen },
      ],
      onSelect: (v) => {
        gridOpen = false;
        void show(Number(v));
      },
      onNav: (delta) => {
        gridOpen = false;
        void show(viewer.getCurrentSlideIndex() + delta);
      },
      onAction: (id) => {
        if (id === 'grid') {
          gridOpen = !gridOpen;
          applyModes();
          syncUi();
          if (gridOpen) void renderThumbnails();
        } else if (id === 'notes') {
          notesOpen = !notesOpen;
          applyModes();
          syncUi();
        }
      },
    });
  }

  async function show(index) {
    if (busy || index < 0 || index >= total) return;
    busy = true;
    try {
      await viewer.goToSlide(index, canvas);
      syncUi();
    } finally {
      busy = false;
    }
  }

  await viewer.render(canvas, { slideIndex: 0, quality: 'high' });
  syncUi();

  addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      gridOpen = false;
      void show(viewer.getCurrentSlideIndex() - 1);
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      gridOpen = false;
      void show(viewer.getCurrentSlideIndex() + 1);
    }
  });
}
