import { instance } from '@viz-js/viz';
import { panZoomStage } from './dom';

export async function render({ text }) {
  const svg = (await instance()).renderSVGElement(text);
  panZoomStage(svg, { maxFitScale: 1.5 });
}
