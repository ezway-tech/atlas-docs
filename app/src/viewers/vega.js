import embed from 'vega-embed';
export async function render({ text }) {
  await embed(document.body.appendChild(document.createElement('div')), JSON.parse(text), {
    renderer: 'svg',
    actions: { export: true, source: false, compiled: false, editor: false },
  });
}
