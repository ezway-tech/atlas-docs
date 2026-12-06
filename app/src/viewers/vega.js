import embed from 'vega-embed';
import { element } from './dom';

function themeConfig(isDark, theme) {
  if (theme && typeof theme === 'object') {
    return {
      background: 'transparent',
      view: { stroke: 'transparent' },
      title: { color: theme.ink || (isDark ? '#eaf0fb' : '#1e2c44') },
      axis: {
        domainColor: theme.line || (isDark ? '#4a5f80' : '#dce3ee'),
        gridColor: theme.soft || (isDark ? '#25344b' : '#f1f4fa'),
        tickColor: theme.line || (isDark ? '#4a5f80' : '#dce3ee'),
        labelColor: theme.body || (isDark ? '#bdcade' : '#455570'),
        titleColor: theme.ink || (isDark ? '#eaf0fb' : '#1e2c44'),
      },
      legend: {
        labelColor: theme.body || (isDark ? '#bdcade' : '#455570'),
        titleColor: theme.ink || (isDark ? '#eaf0fb' : '#1e2c44'),
      },
    };
  }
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

export async function render({ text, dark, theme }) {
  const spec = JSON.parse(text);
  const stage = element('div');
  stage.className = 'vega-stage';

  async function draw(isDark, activeTheme) {
    stage.replaceChildren();
    const target = element('div', null, stage);
    await embed(target, spec, {
      renderer: 'svg',
      config: themeConfig(isDark, activeTheme),
      actions: { export: true, source: false, compiled: false, editor: false },
    });
  }

  await draw(Boolean(dark), theme || null);
  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      void draw(Boolean(event.data.dark), event.data.theme || null);
    }
  });
}
