import * as Viz from '@viz-js/viz';
import { renderToString } from '@plantuml/core';
import { element, panZoomStage } from './dom';

globalThis.PLANTUML_VIZ = Viz;

function renderSvg(lines, dark) {
  return new Promise((resolve, reject) => {
    renderToString(
      lines,
      (svg) => resolve(svg),
      (err) => reject(new Error(String(err || 'Unable to render PlantUML diagram.'))),
      { dark: Boolean(dark), maxSvgSize: 8192 },
    );
  });
}

export async function render({ text, dark }) {
  let isDark = Boolean(dark);
  const lines = String(text || '').split(/\r?\n/);

  async function draw() {
    document.body.replaceChildren();
    const svgText = await renderSvg(lines, isDark);
    const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const svgEl = parsed.querySelector('svg');
    if (svgEl) {
      panZoomStage(document.importNode(svgEl, true), { maxFitScale: 1.5 });
    } else {
      const holder = element('div');
      holder.textContent = svgText;
    }
  }

  await draw();
  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      isDark = Boolean(event.data.dark);
      void draw();
    }
  });
}
