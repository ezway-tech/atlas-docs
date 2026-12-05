import { exportToSvg } from '@excalidraw/excalidraw';
import { panZoomStage } from './dom';

export async function render({ text }) {
  const scene = JSON.parse(text);
  const svg = await exportToSvg({
    elements: scene.elements,
    appState: scene.appState || {},
    files: scene.files || {},
    exportPadding: 16,
  });
  panZoomStage(svg, { maxFitScale: 1.6 });
}
