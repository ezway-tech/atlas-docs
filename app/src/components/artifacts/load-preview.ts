import { atlasFetch } from '@/lib/atlas-client';
import { viewerFor } from '@/lib/viewer-registry';
const noNetwork =
  "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data:; font-src data:; media-src data: blob:; script-src 'unsafe-inline' data:; frame-src about:; form-action 'none'; base-uri 'none'";
const viewerFrameCache = new Map<string, Promise<string>>();
function loadViewerFrame(engine: string, signal: AbortSignal) {
  let cached = viewerFrameCache.get(engine);
  if (!cached) {
    cached = fetch('/atlas-viewers/' + engine + '.txt').then(async (res) => {
      if (!res.ok) {
        viewerFrameCache.delete(engine);
        throw Error((await res.text()).slice(0, 300) || res.statusText);
      }
      return res.text();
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
    const childGestureScript =
      '<script>(function(){var d=null,sp=false;function panKey(e){return e.button===1||(e.button===0&&(e.altKey||sp));}addEventListener("keydown",function(e){if(e.code==="Space"&&!e.ctrlKey&&!e.metaKey&&!e.altKey){sp=true;}},true);addEventListener("keyup",function(e){if(e.code==="Space"){sp=false;}},true);addEventListener("blur",function(){sp=false;d=null;});addEventListener("mousedown",function(e){if(!panKey(e))return;e.preventDefault();e.stopPropagation();d={x:e.clientX,y:e.clientY};},{capture:true,passive:false});addEventListener("auxclick",function(e){if(e.button===1)e.preventDefault();},{capture:true,passive:false});addEventListener("click",function(e){if(e.button===1)e.preventDefault();},{capture:true,passive:false});addEventListener("mousemove",function(e){if(!d)return;if(e.buttons===0){d=null;return;}var dx=e.clientX-d.x,dy=e.clientY-d.y;d={x:e.clientX,y:e.clientY};if(dx!==0||dy!==0)parent.postMessage({__atlasHtmlGesture:true,type:"panMove",dx:dx,dy:dy},"*");},true);addEventListener("mouseup",function(){d=null;},true);addEventListener("wheel",function(e){if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();parent.postMessage({__atlasHtmlGesture:true,type:"wheelZoom",deltaY:e.deltaY,clientX:e.clientX,clientY:e.clientY},"*");},{passive:false,capture:true});})();</script>';
    const hostForwardScript =
      '<script>addEventListener("message",function(e){if(e.data&&e.data.__atlasHtmlGesture)parent.postMessage(e.data,"*");});</script>';
    const child = document.createElement('iframe');
    child.setAttribute('sandbox', 'allow-scripts');
    child.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
    child.srcdoc =
      '<meta http-equiv="Content-Security-Policy" content="' +
      noNetwork +
      '">' +
      template.innerHTML +
      childGestureScript;
    result.frame =
      '<meta http-equiv="Content-Security-Policy" content="' +
      noNetwork +
      '">' +
      child.outerHTML +
      hostForwardScript;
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
