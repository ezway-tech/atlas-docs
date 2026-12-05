import { renderAsync } from 'docx-preview';
export function render({ bytes }) {
  return renderAsync(bytes, document.body, undefined, { useBase64URL: true, renderAltChunks: false });
}
