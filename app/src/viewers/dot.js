import { instance } from '@viz-js/viz';
export async function render({ text }) {
  document.body.append((await instance()).renderSVGElement(text));
}
