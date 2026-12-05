import { exportToSvg } from '@excalidraw/excalidraw';
export async function render({ text }) {
  const scene = JSON.parse(text);
  document.body.append(
    await exportToSvg({
      elements: scene.elements,
      appState: scene.appState || {},
      files: scene.files || {},
      exportPadding: 12,
    }),
  );
}
