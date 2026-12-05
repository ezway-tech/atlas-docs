import { micromark } from 'micromark';
import { element } from './dom';
const join = (value) => (Array.isArray(value) ? value.join('') : String(value ?? ''));
export function render({ text }) {
  for (const cell of JSON.parse(text).cells) {
    const section = element('section');
    if (cell.cell_type === 'markdown') element('div', null, section).innerHTML = micromark(join(cell.source));
    else element('pre', join(cell.source), section);
    for (const output of cell.outputs || []) {
      const data = output.data || {},
        mime = ['image/png', 'image/jpeg'].find((key) => data[key]);
      if (mime) element('img', null, section).src = 'data:' + mime + ';base64,' + join(data[mime]);
      else if (data['text/html'] || data['image/svg+xml']) {
        const frame = element('iframe', null, section);
        frame.setAttribute('sandbox', '');
        frame.srcdoc = join(data['text/html'] || data['image/svg+xml']);
      } else element('pre', join(output.text || output.traceback || data['text/plain']), section);
    }
  }
}
