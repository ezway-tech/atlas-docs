'use client';

import {useEffect, useRef, useState, type CSSProperties} from 'react';
import type {D2, Diagram, Point} from '@d2lang/d2';
import {frameGestureScript} from '@/lib/preview-pan.mjs';
import ExpandablePreview from './ExpandablePreview';
import {Button} from './ui/controls';
import {useLocale} from './LocaleProvider';
import {PreviewZoomStage, usePreviewZoom} from './PreviewZoom';
import {useViewState} from './ViewMemory';

let engine: Promise<D2> | undefined;
function loadEngine() {
  const url = '/atlas-viewers/d2-0.3.0.mjs';
  return engine ??= import(/* webpackIgnore: true */ url)
    .then(module => new module.D2() as D2)
    .catch(error => { engine = undefined; throw error; });
}

function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function routeCrossings(diagram: Diagram) {
  const segments = diagram.connections.flatMap(({route}, connection) =>
    route.flatMap((point: Point | undefined, index) => {
      const previous: Point | undefined = route[index - 1];
      return previous && point ? [{from:previous, to:point, connection}] : [];
    }));
  let count = 0;
  for (const [index, first] of segments.entries()) {
    for (let other = index + 1; other < segments.length; other++) {
      const second = segments[other];
      if (first.connection === second.connection) continue;
      // Count proper intersections between routes, excluding shared endpoints.
      if (side(first.from, first.to, second.from) * side(first.from, first.to, second.to) < 0 &&
          side(second.from, second.to, first.from) * side(second.from, second.to, first.to) < 0) count++;
    }
  }
  return count;
}

async function renderSvg(source: string) {
  const d2 = await loadEngine();
  const base = await d2.compile(source);
  if (base.renderOptions.ascii) return d2.renderSVG(source);
  const {diagram} = base;
  // Keep explicit layouts and preserve the layout shared by animated or linked boards.
  if (!diagram.config?.layoutEngine && !diagram.layers?.length && !diagram.scenarios?.length && !diagram.steps?.length) {
    const crossings = routeCrossings(diagram);
    if (crossings > 0) {
      try {
        const alternative = await d2.compile(source, {layout:'tala'});
        if (routeCrossings(alternative.diagram) < crossings) {
          return await d2.render(alternative.diagram, alternative.renderOptions);
        }
      } catch {
        // The default layout is already available if the alternative cannot render.
      }
    }
  }
  return d2.render(diagram, base.renderOptions);
}

const icons = new Map<string, Promise<string>>();
function embeddedIcon(path: string) {
  let value = icons.get(path);
  if (!value) {
    value = fetch(path).then(async response => {
      if (!response.ok) throw Error('Could not load ' + path);
      const bytes = new Uint8Array(await response.arrayBuffer());
      return 'data:image/png;base64,' + btoa(String.fromCharCode(...bytes));
    }).catch(error => { icons.delete(path); throw error; });
    icons.set(path, value);
  }
  return value;
}

async function renderDiagram(source: string) {
  const svg = await renderSvg(source);
  // The diagram frame only loads embedded fonts and images.
  const paths = [...new Set(svg.match(/\/icons\/aws\/(?:alb|ec2|rds)\.png/g) ?? [])];
  let result = svg;
  for (const path of paths) {
    const data = await embeddedIcon(path);
    result = result.replaceAll('href="' + path + '"', 'href="' + data + '"');
  }
  const root = new DOMParser().parseFromString(result, 'image/svg+xml').documentElement;
  if (!(root instanceof SVGSVGElement)) throw new Error('Invalid D2 diagram SVG');
  const {width, height} = root.viewBox.baseVal;
  if (!(width > 0 && height > 0)) throw new Error('Invalid D2 diagram size');

  const nonce = crypto.randomUUID();
  const content = JSON.stringify(result).replaceAll('<', '\\u003c');
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'`;
  const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
    <style>
      html,body{margin:0;width:100%;height:100%;overflow:hidden}
      body>svg{display:block;width:100%;height:100%;user-select:text}
      text,foreignObject{cursor:text}
    </style>
    <body><script nonce="${nonce}">
      const svg = new DOMParser().parseFromString(${content}, 'image/svg+xml').documentElement;
      svg.querySelectorAll('a,meta').forEach(element => {
        if (element.localName === 'meta') element.remove();
        else {
          element.removeAttribute('href');
          element.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
        }
      });
      document.body.append(svg);
      addEventListener('keydown', event => {
        if (event.ctrlKey || event.metaKey || event.altKey || !${JSON.stringify(previewKeys)}.includes(event.key)) return;
        event.preventDefault();
        parent.postMessage({atlasD2Key: event.key}, '*');
      });
      ${frameGestureScript}
    </script>`;
  return {html, width, ratio:width / height};
}

const previewKeys = ['Escape', '=', '+', '-', '0', 'h', 'H'];

function D2Preview({content, error, fitted, zoom}: {
  content: Awaited<ReturnType<typeof renderDiagram>> | null;
  error: string;
  fitted: boolean;
  zoom: ReturnType<typeof usePreviewZoom>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const iframe = frame.current;
      const key = event.data?.atlasD2Key;
      if (!iframe || event.source !== iframe.contentWindow || !previewKeys.includes(key)) return;
      iframe.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles:true, cancelable:true}));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return <PreviewZoomStage freePan mode="content" scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale} onTogglePan={zoom.togglePan} iframeRef={frame} viewportClassName={`diagram-scroll d2-preview${fitted ? ' d2-preview-fit' : ''}`}>
    {error ? <pre role="alert">{error}</pre> : content && <iframe ref={frame} title="D2" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={content.html}
      style={{'--d2-width':`${content.width}px`, '--d2-ratio':content.ratio} as CSSProperties}/>}
  </PreviewZoomStage>;
}

export default function D2Diagram({source}: {source:string}) {
  const {t} = useLocale();
  const [fitted, setFitted] = useViewState('fit', false);
  const [resetKey, setResetKey] = useState(0);
  const zoom = usePreviewZoom();
  const resetView = (fit: boolean) => {
    setFitted(fit);
    zoom.reset();
    setResetKey(key => key + 1);
  };
  const [preview, setPreview] = useState<{content: Awaited<ReturnType<typeof renderDiagram>> | null; error: string}>({content:null, error:''});
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const content = await renderDiagram(source);
        if (active) setPreview({content, error:''});
      } catch (error) {
        if (active) setPreview({content:null, error:String(error)});
      }
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [source]);

  return <ExpandablePreview title="D2" zoom={{...zoom.handle,onReset:() => resetView(false)}} inlineResizable actions={<Button className="preview-action-btn d2-fit-action" disabled={!preview.content} onClick={() => resetView(true)}>{t('view.fit')}</Button>}>
    {() => <D2Preview key={resetKey} {...preview} fitted={fitted} zoom={zoom}/>}
  </ExpandablePreview>;
}
