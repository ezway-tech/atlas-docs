import mermaid from 'mermaid';
import { element, panZoomStage } from './dom';

let seq = 0;

function mermaidTheme(isDark, theme) {
  if (theme && typeof theme === 'object') {
    return {
      darkMode: isDark,
      background: theme.bg || (isDark ? '#0f1724' : '#ffffff'),
      primaryColor: theme.surface || (isDark ? '#172132' : '#eef2ff'),
      primaryTextColor: theme.ink || (isDark ? '#eaf0fb' : '#1e2c44'),
      primaryBorderColor: theme.line || (isDark ? '#293b54' : '#dce3ee'),
      secondaryColor: theme.soft || (isDark ? '#1e2d42' : '#f4f7fc'),
      secondaryTextColor: theme.body || (isDark ? '#bdcade' : '#455570'),
      secondaryBorderColor: theme.line || (isDark ? '#293b54' : '#d2dce9'),
      tertiaryColor: theme.accentSoft || (isDark ? '#253557' : '#ebefff'),
      tertiaryTextColor: theme.ink || (isDark ? '#eaf0fb' : '#1e2c44'),
      tertiaryBorderColor: theme.accent || (isDark ? '#9baeff' : '#4460dc'),
      lineColor: theme.muted || (isDark ? '#8ea1bd' : '#596880'),
      textColor: theme.body || (isDark ? '#bdcade' : '#455570'),
      mainBkg: theme.surface || (isDark ? '#172132' : '#ffffff'),
      nodeBorder: theme.line || (isDark ? '#293b54' : '#dce3ee'),
      clusterBkg: theme.soft || (isDark ? '#1e2d42' : '#f7f9fd'),
      clusterBorder: theme.line || (isDark ? '#293b54' : '#dce3ee'),
      titleColor: theme.ink || (isDark ? '#eaf0fb' : '#1e2c44'),
      edgeLabelBackground: theme.bg || (isDark ? '#0f1724' : '#ffffff'),
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: '15px',
    };
  }
  return isDark
    ? {
        darkMode: true,
        background: '#0f1724',
        primaryColor: '#1e2d48',
        primaryTextColor: '#eaf0fb',
        primaryBorderColor: '#5875d8',
        secondaryColor: '#172132',
        secondaryTextColor: '#bdcade',
        secondaryBorderColor: '#2e415e',
        tertiaryColor: '#253557',
        tertiaryTextColor: '#eaf0fb',
        tertiaryBorderColor: '#9baeff',
        lineColor: '#879ab5',
        textColor: '#bdcade',
        mainBkg: '#172132',
        nodeBorder: '#5875d8',
        clusterBkg: '#131d2d',
        clusterBorder: '#2e415e',
        edgeLabelBackground: '#0f1724',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
      }
    : {
        darkMode: false,
        background: '#ffffff',
        primaryColor: '#eef2ff',
        primaryTextColor: '#1e2c44',
        primaryBorderColor: '#7b93ee',
        secondaryColor: '#f4f7fc',
        secondaryTextColor: '#455570',
        secondaryBorderColor: '#d2dce9',
        tertiaryColor: '#ebefff',
        tertiaryTextColor: '#1e2c44',
        tertiaryBorderColor: '#4c68e5',
        lineColor: '#748499',
        textColor: '#455570',
        mainBkg: '#ffffff',
        nodeBorder: '#7b93ee',
        clusterBkg: '#f7f9fd',
        clusterBorder: '#dce3ee',
        edgeLabelBackground: '#ffffff',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
      };
}

export async function render({ text, dark, theme }) {
  let isDark = Boolean(dark);
  let activeTheme = theme || null;

  async function draw() {
    document.body.replaceChildren();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      themeVariables: mermaidTheme(isDark, activeTheme),
      themeCSS: '.node rect,.node polygon,.node circle,.node ellipse{rx:8px;ry:8px}',
      flowchart: { htmlLabels: false, curve: 'basis' },
    });
    const { svg } = await mermaid.render('diagram-' + ++seq, text);
    const holder = element('div');
    holder.innerHTML = svg;
    const svgEl = holder.querySelector('svg');
    if (svgEl) {
      panZoomStage(svgEl, { maxFitScale: 1.5 });
    } else {
      document.body.append(holder);
    }
  }

  await draw();
  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      isDark = Boolean(event.data.dark);
      activeTheme = event.data.theme || null;
      void draw();
    }
  });
}
