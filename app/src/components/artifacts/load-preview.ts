import { atlasFetch } from '@/lib/atlas-client';
import { frameGestureScript } from '@/lib/preview-pan.mjs';
import { viewerFor } from '@/lib/viewer-registry';
export const HTML_PREVIEW_CSP =
  "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data:; font-src data:; media-src data: blob:; script-src 'unsafe-inline' data:; frame-src about:; form-action 'none'; base-uri 'none'";
// A sandbox cannot expose its viewport to the parent through contentDocument.
const viewportScript = `<script>
  addEventListener('message', event => {
    if (event.source === parent && event.data === 'atlas:measureViewport') {
      event.stopImmediatePropagation();
      event.ports[0]?.postMessage([innerWidth, innerHeight]);
    }
  });
</script>`;

// Some browsers report a smaller viewport inside sandboxed frames on high-DPI
// screens. Only compensate when both axes agree with the display density.
export function fitPreviewFrame(frame: HTMLIFrameElement) {
  const ratio = window.devicePixelRatio;
  if (ratio <= 1 || ratio > 5) return;
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({data}) => {
    port1.close();
    if (!frame.isConnected || !Array.isArray(data)) return;
    const [width, height] = data;
    if (width > 0 && height > 0 && Math.abs(frame.clientWidth - width * ratio) <= ratio &&
        Math.abs(frame.clientHeight - height * ratio) <= ratio) {
      frame.style.setProperty('--frame-ratio', String(ratio));
    }
  };
  frame.contentWindow?.postMessage('atlas:measureViewport', '*', [port2]);
}

export function htmlPreviewHost(content: string, bridge: string) {
  const child = document.createElement('iframe');
  child.setAttribute('sandbox', 'allow-scripts');
  child.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
  child.srcdoc = content;
  return `<meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}">${child.outerHTML}${viewportScript}${bridge}`;
}
const viewerFrameCache = new Map<string, Promise<string>>();
export function loadViewerFrame(engine: string, signal: AbortSignal) {
  let cached = viewerFrameCache.get(engine);
  if (!cached) {
    cached = fetch('/atlas-viewers/' + engine + '.txt').then(async (res) => {
      if (!res.ok) {
        viewerFrameCache.delete(engine);
        throw Error((await res.text()).slice(0, 300) || res.statusText);
      }
      return (await res.text()).replace('<body>', '<body>' + viewportScript);
    }, (err) => {
      viewerFrameCache.delete(engine);
      throw err;
    });
    viewerFrameCache.set(engine, cached);
  }
  return new Promise<string>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    cached.then(
      (text) => {
        signal.removeEventListener('abort', onAbort);
        resolve(text);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}
export function projectFile(base: string, relative: string) {
  if (!base.startsWith('/api/docs/project/') || /^[a-z]+:|^[\\/#?]|[\\\x00]/i.test(relative))
    throw Error('Choose a relative project file.');
  const parts = base.split('?')[0].split('/').slice(0, -1);
  for (const part of relative.split('/')) {
    const name = decodeURIComponent(part);
    if (name === '..') {
      if (parts.length <= 4) throw Error('Outside project');
      parts.pop();
      continue;
    }
    if (!name || name === '.') continue;
    if (name.startsWith('.') || /[\\/:]/.test(name)) throw Error('Invalid project file.');
    const code = /^[a-zA-Z0-9_. -]+$/.test(name)
      ? name
      : '~' +
        btoa(Array.from(new TextEncoder().encode(name), (b) => String.fromCharCode(b)).join(''))
          .replaceAll('+', '-')
          .replaceAll('/', '_')
          .replace(/=+$/, '');
    parts.push(encodeURIComponent(code));
  }
  return parts.join('/') + '?bytes=1';
}
async function read(url: string, signal: AbortSignal, atlas = true) {
  const res = await (atlas ? atlasFetch(url, { signal }) : fetch(url, { signal }));
  if (!res.ok) throw Error((await res.text()).slice(0, 300) || res.statusText);
  return res;
}
function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
export async function loadPreview(
  name: string,
  src: string | undefined,
  source: string | undefined,
  signal: AbortSignal,
  onSource: (text: string) => void,
) {
  const initial = viewerFor(name)!;
  const bytes =
    source !== undefined
      ? new TextEncoder().encode(source).buffer
      : await (await read(src!, signal)).arrayBuffer();
  const text = initial.text ? new TextDecoder().decode(bytes) : '';
  if (initial.text) onSource(text);
  const format = viewerFor(name, text)!;
  const { engine } = format;
  const assets: Record<string, ArrayBuffer> = Object.create(null);
  const original = new Blob([bytes], { type: format.mime });
  const result = { bytes, text, name, engine, assets, original, frame: '', output: null as Blob | null };
  if (engine === 'html') {
    const template = document.createElement('template');
    template.innerHTML = text;
    if (src?.startsWith('/api/docs/project/')) {
      for (const el of template.content.querySelectorAll('img[src],script[src],link[rel=stylesheet][href]')) {
        const attr = el.tagName === 'LINK' ? 'href' : 'src',
          ref = el.getAttribute(attr)!;
        if (!ref || /^(?:[a-z]+:|\/|#)/i.test(ref)) continue;
        const content = await read(projectFile(src, ref), signal);
        const type =
          el.tagName === 'SCRIPT'
            ? 'text/javascript'
            : el.tagName === 'LINK'
              ? 'text/css'
              : viewerFor(ref)?.mime || 'image/' + (ref.split('.').pop() || 'png');
        el.setAttribute(attr, await dataUrl(new Blob([await content.arrayBuffer()], { type })));
      }
    }
    const hostForwardScript = `<script>
      const preview = document.querySelector('iframe');
      addEventListener('message', event => {
        const frame = preview.contentWindow;
        if (event.source === parent && ['panMode','panDrag','panEnd'].includes(event.data?.type)) frame.postMessage(event.data, '*');
        else if (event.source === frame && (event.data?.__atlasHtmlGesture||typeof event.data?.atlasSecret==='string')) parent.postMessage(event.data, '*');
      });
    </script>`;
    const content =
      '<meta http-equiv="Content-Security-Policy" content="' +
      HTML_PREVIEW_CSP +
      '">' +
      template.innerHTML +
      String.raw`<script>(()=>{
        const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
        const nodes=[];
        while(walker.nextNode())nodes.push(walker.currentNode);
        for(const node of nodes){
          if(node.parentElement.closest('script,style,textarea,code,pre,a,button'))continue;
          const text=node.data,parts=[];let offset=0;
          for(const m of text.matchAll(/\[\[secret:([\w-]{1,80})\]\]/g)){
            const button=document.createElement('button');
            button.type='button';button.textContent='🔐 Secret';
            button.onclick=e=>{if(e.isTrusted)parent.postMessage({atlasSecret:m[1]},'*')};
            parts.push(text.slice(offset,m.index),button);offset=m.index+m[0].length;
          }
          if(offset)node.replaceWith(...parts,text.slice(offset));
        }
      })()</script>` +
      '<script>' + frameGestureScript + '</script>';
    result.frame = htmlPreviewHost(content, hostForwardScript);
    return result;
  }
  if (engine === 'media' || engine === 'svg') {
    result.output = original;
    return result;
  }
  if (engine === 'model' && /\.gltf$/i.test(name)) {
    const model = JSON.parse(text);
    for (const item of [...(model.buffers || []), ...(model.images || [])]) {
      if (!item.uri || item.uri.startsWith('data:') || assets[item.uri]) continue;
      if (!src) throw Error('Open the model in its project folder to load ' + item.uri);
      assets[item.uri] = await (await read(projectFile(src, item.uri), signal)).arrayBuffer();
    }
  }
  result.frame = await loadViewerFrame(engine, signal);
  return result;
}
