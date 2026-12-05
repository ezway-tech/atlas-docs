import embed from 'vega-embed';
import { element } from './dom';

function themeConfig(isDark) {
  if (!isDark) {
    return {
      background: 'transparent',
      view: { stroke: 'transparent' },
    };
  }
  return {
    background: 'transparent',
    view: { stroke: 'transparent' },
    title: { color: '#eaf0fb' },
    axis: {
      domainColor: '#4a5f80',
      gridColor: '#25344b',
      tickColor: '#4a5f80',
      labelColor: '#bdcade',
      titleColor: '#eaf0fb',
    },
    legend: {
      labelColor: '#bdcade',
      titleColor: '#eaf0fb',
    },
  };
}

export async function render({ text, dark }) {
  const spec = JSON.parse(text);
  const stage = element('div');
  stage.className = 'vega-stage';

  async function draw(isDark) {
    stage.replaceChildren();
    const target = element('div', null, stage);
    await embed(target, spec, {
      renderer: 'svg',
      config: themeConfig(isDark),
      actions: { export: true, source: false, compiled: false, editor: false },
    });
  }

  await draw(Boolean(dark));
  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      void draw(Boolean(event.data.dark));
    }
  });
}
