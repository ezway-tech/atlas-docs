'use client';
import { useEffect, useRef, useState } from 'react';
import { kinds, makeChart, numeric, type TableData } from '@/lib/table-chart';
import { useUiAppearance } from '@/lib/ui-theme';
import { useLocale } from './LocaleProvider';
import { useViewState } from './ViewMemory';
import { Button } from './ui/controls';
import { Select } from './ui/select';
import { PreviewZoomStage, type usePreviewZoom } from './PreviewZoom';
import { loadViewerFrame } from './artifacts/load-preview';

type Zoom = ReturnType<typeof usePreviewZoom>;
export default function TableChart({ table, zoom }: { table: TableData; zoom: Zoom }) {
  const { t } = useLocale();
  const { labels, rows } = table;
  const [kind, setKind] = useViewState('chartType', 'bar');
  const [fields, setFields] = useViewState<Record<number, string>>('chartColumns', {});
  const [status, setStatus] = useState('');
  const options = labels.map((label, i) => ({ label: label || '#' + (i + 1), value: String(i) }));
  const numbers = labels.flatMap((_, i) =>
    rows.length && rows.every((row) => Number.isFinite(numeric(row[i]))) ? [i] : [],
  );
  const grouped = kind === 'heatmap' || kind === 'sankey';
  const column = (slot: number, fallback: number) => {
    const index = labels.indexOf(fields[slot]);
    return index < 0 ? fallback : index;
  };
  const y = column(1, numbers.find((i) => i !== 0) ?? numbers[0] ?? 1);
  const x = column(0, (kind === 'scatter' ? numbers.find((i) => i !== y) : undefined) ?? (y === 0 ? 1 : 0));
  const other = labels.map((_, i) => i).filter((i) => i !== x && i !== y);
  const g = column(2, other.find((i) => !numbers.includes(i)) ?? other[0] ?? -1);
  const spec = makeChart(table, kind, x, y, g);
  const text = JSON.stringify(spec);
  const select = (index: number, key: string) => (
    <label>
      {t('chart.' + key)}
      <Select
        label={t('chart.' + key)}
        value={[x, y, g][index] < 0 ? '' : String([x, y, g][index])}
        options={options}
        onValueChange={(v) => {
          setFields({ ...fields, [index]: labels[Number(v)] });
          setStatus('');
        }}
      />
    </label>
  );
  async function copy() {
    try {
      const lang = spec?.$schema.includes('schema/vega-lite/') ? 'vega-lite' : 'vega';
      await navigator.clipboard.writeText(['```' + lang, text, '```'].join('\n'));
      setStatus('common.copied');
    } catch {
      setStatus('chart.failed');
    }
  }
  return (
    <>
      <div className="reading-table-tools">
        <Select
          label={t('chart.type')}
          value={kind}
          options={kinds.map((value) => ({ value, label: t('chart.' + value) }))}
          onValueChange={(value) => {
            setKind(value);
            if ((kind === 'scatter') !== (value === 'scatter')) setFields({ 1: fields[1] });
            setStatus('');
          }}
        />
        {select(0, kind === 'sankey' ? 'from' : 'x')}
        {grouped && select(2, kind === 'sankey' ? 'to' : 'group')}
        {select(1, 'value')}
        {spec && (
          <Button size="sm" variant="ghost" onClick={copy}>
            {t('chart.copy')}
          </Button>
        )}
        {status && <output>{t(status)}</output>}
      </div>
      {spec ? (
        <Plot text={text} zoom={zoom} />
      ) : (
        <p role="status" className="empty">
          {t('chart.invalid')}
        </p>
      )}
    </>
  );
}

function Plot({ text, zoom }: { text: string; zoom: Zoom }) {
  const { t } = useLocale();
  const { isDark, palette } = useUiAppearance();
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    loadViewerFrame('vega', controller.signal).then(setHtml, () => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, []);
  if (error) return <p role="alert">{t('chart.failed')}</p>;
  if (!html) return <p role="status">{t('workspace.doc.loading')}</p>;
  return (
    <PreviewZoomStage
      mode="iframe"
      viewportClassName="artifact-iframe-viewport"
      iframeRef={frame}
      scale={zoom.scale}
      panMode={zoom.panMode}
      onScaleChange={zoom.setScale}
    >
      <iframe
        key={text + palette.id + isDark}
        ref={frame}
        title={t('chart.title')}
        sandbox="allow-scripts allow-downloads"
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
        srcDoc={html}
        onLoad={(e) =>
          e.currentTarget.contentWindow?.postMessage(
            { name: 'chart.json', text, dark: isDark, theme: palette.tokens },
            '*',
          )
        }
      />
    </PreviewZoomStage>
  );
}
