import mermaid from 'mermaid';
let seq = 0;
export async function render({ text, dark }) {
  async function draw(isDark) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: isDark ? 'dark' : 'default' });
    const { svg } = await mermaid.render('diagram-' + ++seq, text);
    document.body.innerHTML = svg;
  }
  await draw(Boolean(dark));
  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      void draw(Boolean(event.data.dark));
    }
  });
}
