import mermaid from 'mermaid';
export async function render({ text }) {
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
  const { svg } = await mermaid.render('diagram', text);
  document.body.innerHTML = svg;
}
