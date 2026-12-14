'use client';

import {useEffect, useState} from 'react';
import ExpandablePreview from './ExpandablePreview';
import {Button} from './ui/controls';
import {useLocale} from './LocaleProvider';
import {PreviewZoomStage, usePreviewZoom} from './PreviewZoom';

interface Engine {
  renderSVG(source: string): Promise<string>;
}

let engine: Promise<Engine> | undefined;
function loadEngine() {
  const url = '/atlas-viewers/d2-0.3.0.mjs';
  return engine ??= import(/* webpackIgnore: true */ url)
    .then(module => new module.D2() as Engine)
    .catch(error => { engine = undefined; throw error; });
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
  const svg = await (await loadEngine()).renderSVG(source);
  // SVGs displayed as images cannot load nested image files. Inline bundled icons.
  const paths = [...new Set(svg.match(/\/icons\/aws\/(?:alb|ec2|rds)\.png/g) ?? [])];
  let result = svg;
  for (const path of paths) {
    const data = await embeddedIcon(path);
    result = result.replaceAll('href="' + path + '"', 'href="' + data + '"');
  }
  return new Blob([result], {type:'image/svg+xml'});
}

export default function D2Diagram({source}: {source:string}) {
  const {t} = useLocale();
  const [resetKey, setResetKey] = useState(0);
  const zoom = usePreviewZoom();
  const fit = () => { zoom.reset(); setResetKey(key => key + 1); };
  const [preview, setPreview] = useState({url:'', error:''});
  useEffect(() => {
    let active = true;
    let url = '';
    const timer = setTimeout(async () => {
      try {
        const blob = await renderDiagram(source);
        if (!active) return;
        url = URL.createObjectURL(blob);
        setPreview({url, error:''});
      } catch (error) {
        if (active) setPreview({url:'', error:String(error)});
      }
    }, 180);
    return () => { active = false; clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
  }, [source]);

  return <ExpandablePreview title="D2" zoom={{...zoom.handle,onReset:fit}} inlineResizable actions={<Button className="preview-action-btn" onClick={fit}>{t('view.fit')}</Button>}>
    {() => <PreviewZoomStage key={resetKey} freePan mode="content" scale={zoom.scale} panMode={zoom.panMode} onScaleChange={zoom.setScale} onTogglePan={zoom.togglePan} viewportClassName="diagram-scroll">{preview.error
      ? <pre role="alert">{preview.error}</pre>
      : preview.url && <img draggable={false} alt="D2" src={preview.url} style={{maxWidth:'100%', height:'auto'}}/>}</PreviewZoomStage>}
  </ExpandablePreview>;
}
