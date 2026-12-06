export const UI_APPEARANCE_KEY = 'atlas-ui-appearance';
export const UI_THEME_KEY = 'atlas-ui-theme';
export const LEGACY_THEME_KEYS = ['atlas-projects-theme', 'atlas-help-theme'] as const;

export type UiSize = 'compact' | 'standard' | 'large' | 'xlarge';
export type ThemeMode = 'light' | 'dark' | 'system';
export type LightPaletteId = 'atlas-light' | 'ivory';
export type DarkPaletteId = 'atlas-navy' | 'graphite' | 'warm-dark';
export type PaletteId = LightPaletteId | DarkPaletteId;

export type UiAppearance = {
  size: UiSize;
  mode: ThemeMode;
  lightPalette: LightPaletteId;
  darkPalette: DarkPaletteId;
};

export type PaletteTokens = {
  bg: string;
  surface: string;
  sidebar: string;
  soft: string;
  hover: string;
  line: string;
  ink: string;
  body: string;
  muted: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  focusRing: string;
  danger: string;
  dangerInk: string;
  dangerSoft: string;
  warn: string;
  warnSoft: string;
  success: string;
  successSoft: string;
  codeBg: string;
  codeInk: string;
  codeMuted: string;
  codeLine: string;
  markBg: string;
  markInk: string;
  backdrop: string;
  folderTint: string;
};

export type PaletteDefinition = {
  id: PaletteId;
  kind: 'light' | 'dark';
  labelKey: string;
  descKey: string;
  tokens: PaletteTokens;
};

export const UI_SIZE_OPTIONS: readonly {
  id: UiSize;
  scale: number;
  percent: number;
  labelKey: string;
}[] = [
  {id: 'compact', scale: 0.9, percent: 90, labelKey: 'appearance.size.compact'},
  {id: 'standard', scale: 1, percent: 100, labelKey: 'appearance.size.standard'},
  {id: 'large', scale: 1.15, percent: 115, labelKey: 'appearance.size.large'},
  {id: 'xlarge', scale: 1.3, percent: 130, labelKey: 'appearance.size.xlarge'},
] as const;

export const UI_SCALE_BY_SIZE: Record<UiSize, number> = {
  compact: 0.9,
  standard: 1,
  large: 1.15,
  xlarge: 1.3,
};

export const LIGHT_PALETTES: readonly PaletteDefinition[] = [
  {
    id: 'atlas-light',
    kind: 'light',
    labelKey: 'appearance.palette.atlasLight',
    descKey: 'appearance.palette.atlasLightDesc',
    tokens: {
      bg: '#f7f9fd',
      surface: '#ffffff',
      sidebar: '#f8faff',
      soft: '#f1f4fa',
      hover: '#eaf0f8',
      line: '#dce3ee',
      ink: '#1e2c44',
      body: '#455570',
      muted: '#596880',
      accent: '#4460dc',
      accentInk: '#ffffff',
      accentSoft: '#ebefff',
      focusRing: '#4460dc',
      danger: '#c43b45',
      dangerInk: '#ffffff',
      dangerSoft: '#fdecec',
      warn: '#9a4706',
      warnSoft: '#fef3c7',
      success: '#157347',
      successSoft: '#e6f6ed',
      codeBg: '#132033',
      codeInk: '#dde8fb',
      codeMuted: '#9db1d1',
      codeLine: '#ffffff26',
      markBg: '#ffe2a2',
      markInk: '#27283c',
      backdrop: '#091324aa',
      folderTint: '#5b6dd4',
    },
  },
  {
    id: 'ivory',
    kind: 'light',
    labelKey: 'appearance.palette.ivory',
    descKey: 'appearance.palette.ivoryDesc',
    tokens: {
      bg: '#F5F1E8',
      surface: '#FFFCF5',
      sidebar: '#F1ECE1',
      soft: '#EAE4D7',
      hover: '#E5DFD0',
      line: '#D6CEBE',
      ink: '#302E29',
      body: '#4D4941',
      muted: '#635D53',
      accent: '#376354',
      accentInk: '#FFFCF5',
      accentSoft: '#E3EDE8',
      focusRing: '#376354',
      danger: '#B8323B',
      dangerInk: '#FFFCF5',
      dangerSoft: '#FCECEC',
      warn: '#8F4B0A',
      warnSoft: '#F9EBD2',
      success: '#286646',
      successSoft: '#E5F2EA',
      codeBg: '#2B2924',
      codeInk: '#F3EFE6',
      codeMuted: '#B7B0A4',
      codeLine: '#ffffff24',
      markBg: '#F6DCA2',
      markInk: '#302E29',
      backdrop: '#1C191499',
      folderTint: '#376354',
    },
  },
];

export const DARK_PALETTES: readonly PaletteDefinition[] = [
  {
    id: 'atlas-navy',
    kind: 'dark',
    labelKey: 'appearance.palette.atlasNavy',
    descKey: 'appearance.palette.atlasNavyDesc',
    tokens: {
      bg: '#0f1724',
      surface: '#172132',
      sidebar: '#131d2d',
      soft: '#1e2d42',
      hover: '#24344d',
      line: '#293b54',
      ink: '#eaf0fb',
      body: '#bdcade',
      muted: '#8ea1bd',
      accent: '#9baeff',
      accentInk: '#0f1724',
      accentSoft: '#253557',
      focusRing: '#9baeff',
      danger: '#f4878e',
      dangerInk: '#1a090c',
      dangerSoft: '#3b1a22',
      warn: '#f6be4f',
      warnSoft: '#382b12',
      success: '#67d99b',
      successSoft: '#143326',
      codeBg: '#0c1320',
      codeInk: '#dde8fb',
      codeMuted: '#8ea1bd',
      codeLine: '#293b54',
      markBg: '#ffe2a2',
      markInk: '#27283c',
      backdrop: '#091324cc',
      folderTint: '#9baeff',
    },
  },
  {
    id: 'graphite',
    kind: 'dark',
    labelKey: 'appearance.palette.graphite',
    descKey: 'appearance.palette.graphiteDesc',
    tokens: {
      bg: '#1D1E20',
      surface: '#28292C',
      sidebar: '#222326',
      soft: '#323438',
      hover: '#36383D',
      line: '#404248',
      ink: '#EBE9E5',
      body: '#C7C4BE',
      muted: '#A7A49E',
      accent: '#BCA7EA',
      accentInk: '#1D1E20',
      accentSoft: '#3A344B',
      focusRing: '#BCA7EA',
      danger: '#F28B92',
      dangerInk: '#1D1E20',
      dangerSoft: '#3E2226',
      warn: '#EBB95E',
      warnSoft: '#3A2E1A',
      success: '#74D69D',
      successSoft: '#1D3729',
      codeBg: '#161719',
      codeInk: '#EBE9E5',
      codeMuted: '#A29F99',
      codeLine: '#404248',
      markBg: '#F4D897',
      markInk: '#1D1E20',
      backdrop: '#111214cc',
      folderTint: '#BCA7EA',
    },
  },
  {
    id: 'warm-dark',
    kind: 'dark',
    labelKey: 'appearance.palette.warmDark',
    descKey: 'appearance.palette.warmDarkDesc',
    tokens: {
      bg: '#24201E',
      surface: '#302A27',
      sidebar: '#2A2422',
      soft: '#3B332F',
      hover: '#413833',
      line: '#4B413C',
      ink: '#EFE5DA',
      body: '#CFC2B5',
      muted: '#B2A496',
      accent: '#E9B78B',
      accentInk: '#24201E',
      accentSoft: '#46382E',
      focusRing: '#E9B78B',
      danger: '#F2908C',
      dangerInk: '#24201E',
      dangerSoft: '#442524',
      warn: '#F0C06B',
      warnSoft: '#3E301B',
      success: '#82D498',
      successSoft: '#213828',
      codeBg: '#1B1715',
      codeInk: '#EFE5DA',
      codeMuted: '#AD9F91',
      codeLine: '#4B413C',
      markBg: '#F4D59A',
      markInk: '#24201E',
      backdrop: '#161311cc',
      folderTint: '#E9B78B',
    },
  },
];

export const ALL_PALETTES: readonly PaletteDefinition[] = [...LIGHT_PALETTES, ...DARK_PALETTES];

export const PALETTE_MAP: Record<PaletteId, PaletteDefinition> = Object.fromEntries(
  ALL_PALETTES.map(p => [p.id, p]),
) as Record<PaletteId, PaletteDefinition>;

export const DEFAULT_APPEARANCE: UiAppearance = {
  size: 'standard',
  mode: 'system',
  lightPalette: 'atlas-light',
  darkPalette: 'graphite',
};

export function isUiSize(value: unknown): value is UiSize {
  return value === 'compact' || value === 'standard' || value === 'large' || value === 'xlarge';
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function isLightPalette(value: unknown): value is LightPaletteId {
  return value === 'atlas-light' || value === 'ivory';
}

export function isDarkPalette(value: unknown): value is DarkPaletteId {
  return value === 'atlas-navy' || value === 'graphite' || value === 'warm-dark';
}

export function isPaletteId(value: unknown): value is PaletteId {
  return isLightPalette(value) || isDarkPalette(value);
}

export function sanitizeAppearance(
  input: unknown,
  fallback: UiAppearance = DEFAULT_APPEARANCE,
): UiAppearance | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const hasAny =
    'size' in raw || 'mode' in raw || 'lightPalette' in raw || 'darkPalette' in raw;
  if (!hasAny) return null;
  return {
    size: isUiSize(raw.size) ? raw.size : fallback.size,
    mode: isThemeMode(raw.mode) ? raw.mode : fallback.mode,
    lightPalette: isLightPalette(raw.lightPalette) ? raw.lightPalette : fallback.lightPalette,
    darkPalette: isDarkPalette(raw.darkPalette) ? raw.darkPalette : fallback.darkPalette,
  };
}

export function appearanceFromLegacyTheme(theme: unknown): UiAppearance | null {
  if (theme === 'light') {
    return {
      size: 'standard',
      mode: 'light',
      lightPalette: 'atlas-light',
      darkPalette: 'atlas-navy',
    };
  }
  if (theme === 'dark') {
    return {
      size: 'standard',
      mode: 'dark',
      lightPalette: 'atlas-light',
      darkPalette: 'atlas-navy',
    };
  }
  if (theme === 'system') {
    return {...DEFAULT_APPEARANCE};
  }
  return null;
}

export type ResolvedAppearance = {
  appearance: UiAppearance;
  systemDark: boolean;
  isDark: boolean;
  paletteId: PaletteId;
  palette: PaletteDefinition;
  scale: number;
};

export function resolveAppearance(
  appearance: UiAppearance,
  systemDark: boolean,
): ResolvedAppearance {
  const isDark =
    appearance.mode === 'dark' ? true : appearance.mode === 'light' ? false : systemDark;
  const paletteId: PaletteId = isDark ? appearance.darkPalette : appearance.lightPalette;
  const palette = PALETTE_MAP[paletteId] || PALETTE_MAP[isDark ? 'graphite' : 'atlas-light'];
  return {
    appearance,
    systemDark,
    isDark,
    paletteId: palette.id,
    palette,
    scale: UI_SCALE_BY_SIZE[appearance.size] ?? 1,
  };
}

export function buildAppearanceHeadScript(): string {
  return `try{
var d=document.documentElement;
var sizes={compact:1,standard:1,large:1,xlarge:1};
var modes={light:1,dark:1,system:1};
var lights={'atlas-light':1,ivory:1};
var darks={'atlas-navy':1,graphite:1,'warm-dark':1};
var a=null;
var raw=localStorage.getItem('${UI_APPEARANCE_KEY}');
if(raw){try{var p=JSON.parse(raw);if(p&&typeof p==='object'){a={size:sizes[p.size]?p.size:'standard',mode:modes[p.mode]?p.mode:'system',lightPalette:lights[p.lightPalette]?p.lightPalette:'atlas-light',darkPalette:darks[p.darkPalette]?p.darkPalette:'graphite'};}}catch{}}
if(!a){for(var i=0,ks=['${UI_THEME_KEY}','${LEGACY_THEME_KEYS[0]}','${LEGACY_THEME_KEYS[1]}'];i<ks.length;i++){var v=localStorage.getItem(ks[i]);if(v==='light'||v==='dark'){a={size:'standard',mode:v,lightPalette:'atlas-light',darkPalette:'atlas-navy'};break;}}}
if(!a){var sa=d.getAttribute('data-library-appearance');if(sa){try{var sp=JSON.parse(sa);if(sp&&typeof sp==='object'){a={size:sizes[sp.size]?sp.size:'standard',mode:modes[sp.mode]?sp.mode:'system',lightPalette:lights[sp.lightPalette]?sp.lightPalette:'atlas-light',darkPalette:darks[sp.darkPalette]?sp.darkPalette:'graphite'};}}catch{}}}
if(!a){var st=d.getAttribute('data-library-theme');if(st==='light'||st==='dark'){a={size:'standard',mode:st,lightPalette:'atlas-light',darkPalette:'atlas-navy'};}}
if(!a){a={size:'standard',mode:'system',lightPalette:'atlas-light',darkPalette:'graphite'};}
var sys=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;
var isDark=a.mode==='dark'?true:a.mode==='light'?false:sys;
var pal=isDark?a.darkPalette:a.lightPalette;
d.dataset.uiSize=a.size;
d.dataset.uiMode=a.mode;
d.dataset.uiPalette=pal;
d.classList.toggle('dark',isDark);
d.style.colorScheme=isDark?'dark':'light';
}catch{}`;
}
