import { micromark } from 'micromark';
import { element, hostControls, scrollShell } from './dom';

const join = (value) => (Array.isArray(value) ? value.join('') : String(value ?? ''));
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');

export function render({ text }) {
  const nb = JSON.parse(text);
  const cells = nb.cells || [];
  const kernel =
    nb.metadata?.kernelspec?.display_name ||
    nb.metadata?.language_info?.name ||
    'Notebook';

  let showCode = true;
  let showOutputs = true;
  let outlineOpen = false;

  const { bar, body } = scrollShell();
  bar.classList.add('nb-bar');

  const metaBadge = element('span', `${kernel} · ${cells.length} cells`, bar);
  metaBadge.className = 'nb-meta-badge';

  const outlinePanel = element('div', null, body);
  outlinePanel.className = 'nb-outline is-hidden';

  const root = element('div', null, body);
  root.className = 'nb-root';

  const headings = [];

  for (const [idx, cell] of cells.entries()) {
    const section = element('section', null, root);
    section.className = `nb-cell nb-${cell.cell_type || 'code'}`;

    if (cell.cell_type === 'markdown') {
      const md = element('div', null, section);
      md.className = 'nb-md';
      md.innerHTML = micromark(join(cell.source));
      for (const h of md.querySelectorAll('h1, h2, h3, h4')) {
        const hid = `nb-h-${headings.length}`;
        h.id = hid;
        headings.push({
          id: hid,
          level: Number(h.tagName.slice(1)),
          title: (h.textContent || '').trim(),
          el: h,
        });
      }
      continue;
    }

    const codeGroup = element('div', null, section);
    codeGroup.className = 'nb-code-group';
    const inputRow = element('div', null, codeGroup);
    inputRow.className = 'nb-row';
    const prompt = element('span', `In [${cell.execution_count ?? idx + 1}]`, inputRow);
    prompt.className = 'nb-prompt';
    const codeWrap = element('div', null, inputRow);
    codeWrap.className = 'nb-code-wrap';
    const srcText = join(cell.source);
    const code = element('pre', srcText, codeWrap);
    code.className = 'nb-code';
    const copyBtn = element('button', 'Copy', codeWrap);
    copyBtn.type = 'button';
    copyBtn.className = 'ui-button btn ghost nb-copy-btn';
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(srcText);
        copyBtn.textContent = 'Copied';
        setTimeout(() => (copyBtn.textContent = 'Copy'), 1200);
      } catch {}
    };

    if ((cell.outputs || []).length) {
      const outsWrap = element('div', null, section);
      outsWrap.className = 'nb-outputs-wrap';
      for (const output of cell.outputs) {
        const outRow = element('div', null, outsWrap);
        outRow.className = 'nb-row nb-out-row';
        const outPrompt = element(
          'span',
          output.execution_count != null ? `Out [${output.execution_count}]` : 'Out',
          outRow,
        );
        outPrompt.className = 'nb-prompt nb-prompt-out';

        const outBody = element('div', null, outRow);
        outBody.className = 'nb-out';

        const data = output.data || {};
        const mime = ['image/png', 'image/jpeg'].find((key) => data[key]);
        if (mime) {
          element('img', null, outBody).src = 'data:' + mime + ';base64,' + join(data[mime]);
        } else if (data['text/html'] || data['image/svg+xml']) {
          const frame = element('iframe', null, outBody);
          frame.setAttribute('sandbox', '');
          frame.srcdoc =
            '<style>body{margin:8px;font:13px system-ui;color:#1e2c44}table{border-collapse:collapse}th,td{border:1px solid #d0d7e2;padding:4px 8px}</style>' +
            join(data['text/html'] || data['image/svg+xml']);
        } else {
          const textOut = stripAnsi(join(output.text || output.traceback || data['text/plain']));
          const pre = element('pre', textOut, outBody);
          pre.className = output.output_type === 'error' ? 'nb-error' : 'nb-text-out';
        }
      }
    }
  }

  if (headings.length) {
    element('strong', 'Notebook headings', outlinePanel).className = 'nb-outline-title';
    const list = element('div', null, outlinePanel);
    list.className = 'nb-outline-list';
    for (const h of headings) {
      const btn = element('button', h.title, list);
      btn.type = 'button';
      btn.className = 'nb-outline-item';
      btn.style.paddingLeft = `${8 + (h.level - 1) * 12}px`;
      btn.onclick = () => h.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function applyVisibility() {
    root.querySelectorAll('.nb-code-group').forEach((el) => el.classList.toggle('is-hidden', !showCode));
    root.querySelectorAll('.nb-outputs-wrap').forEach((el) => el.classList.toggle('is-hidden', !showOutputs));
    outlinePanel.classList.toggle('is-hidden', !outlineOpen || !headings.length);
  }

  function syncUi() {
    hostControls({
      select: headings.length
        ? {
            label: 'Section',
            value: headings[0].id,
            options: headings.map((h) => ({
              value: h.id,
              label: `${'  '.repeat(h.level - 1)}${h.title}`,
            })),
          }
        : null,
      actions: [
        ...(headings.length ? [{ id: 'outline', label: `Outline (${headings.length})`, pressed: outlineOpen }] : []),
        { id: 'code', label: 'Code', pressed: showCode },
        { id: 'outputs', label: 'Outputs', pressed: showOutputs },
      ],
      onSelect: (id) => {
        const hit = headings.find((h) => h.id === id);
        hit?.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      onAction: (id) => {
        if (id === 'outline') outlineOpen = !outlineOpen;
        else if (id === 'code') showCode = !showCode;
        else if (id === 'outputs') showOutputs = !showOutputs;
        applyVisibility();
        syncUi();
      },
    });
  }

  applyVisibility();
  syncUi();
}
