'use client';

import {useSyncExternalStore} from 'react';
import {atlasJson} from '@/lib/atlas-client';
import {
  DEFAULT_APPEARANCE,
  LEGACY_THEME_KEYS,
  UI_APPEARANCE_KEY,
  UI_THEME_KEY,
  appearanceFromLegacyTheme,
  resolveAppearance,
  sanitizeAppearance,
  type ResolvedAppearance,
  type UiAppearance,
} from './ui-appearance-tokens';

export * from './ui-appearance-tokens';

const listeners = new Set<() => void>();
const SERVER_SNAPSHOT: ResolvedAppearance = resolveAppearance(DEFAULT_APPEARANCE, false);
let cachedSnapshot: ResolvedAppearance | null = null;
let cachedKey = '';

function notifyListeners() {
  cachedSnapshot = null;
  for (const listener of listeners) listener();
}

export function readSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function readStoredAppearance(): UiAppearance | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(UI_APPEARANCE_KEY);
    if (raw) {
      const parsed = sanitizeAppearance(JSON.parse(raw));
      if (parsed) return parsed;
    }
    for (const key of [UI_THEME_KEY, ...LEGACY_THEME_KEYS]) {
      const legacy = appearanceFromLegacyTheme(localStorage.getItem(key));
      if (legacy && (legacy.mode === 'light' || legacy.mode === 'dark')) return legacy;
    }
  } catch {
    // Ignore storage access failures.
  }
  return null;
}

function readLibraryAttributeAppearance(): UiAppearance | null {
  if (typeof document === 'undefined') return null;
  const root = document.documentElement;
  const rawApp = root.getAttribute('data-library-appearance');
  if (rawApp) {
    try {
      const parsed = sanitizeAppearance(JSON.parse(rawApp));
      if (parsed) return parsed;
    } catch {
      // Ignore malformed attribute.
    }
  }
  const rawTheme = root.getAttribute('data-library-theme');
  if (rawTheme === 'light' || rawTheme === 'dark') {
    return appearanceFromLegacyTheme(rawTheme);
  }
  return null;
}

let libraryFallbackAppearance: UiAppearance | null = null;

export function readCurrentAppearance(): UiAppearance {
  return (
    readStoredAppearance() ||
    libraryFallbackAppearance ||
    readLibraryAttributeAppearance() ||
    DEFAULT_APPEARANCE
  );
}

export function applyUiAppearance(
  appearance: UiAppearance,
  systemDark = readSystemDark(),
): ResolvedAppearance {
  const resolved = resolveAppearance(appearance, systemDark);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.uiSize = resolved.appearance.size;
    root.dataset.uiMode = resolved.appearance.mode;
    root.dataset.uiPalette = resolved.paletteId;
    root.classList.toggle('dark', resolved.isDark);
    root.style.colorScheme = resolved.isDark ? 'dark' : 'light';
  }
  return resolved;
}

function getSnapshot(): ResolvedAppearance {
  if (typeof window === 'undefined') return SERVER_SNAPSHOT;
  const appearance = readCurrentAppearance();
  const sysDark = readSystemDark();
  const key = `${appearance.size}|${appearance.mode}|${appearance.lightPalette}|${appearance.darkPalette}|${sysDark ? 1 : 0}`;
  if (cachedSnapshot && cachedKey === key) return cachedSnapshot;
  cachedKey = key;
  cachedSnapshot = resolveAppearance(appearance, sysDark);
  return cachedSnapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUiAppearance(): ResolvedAppearance {
  return useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT);
}

export function startAppearanceSync(): () => void {
  if (typeof window === 'undefined') return () => {};
  const refresh = () => {
    applyUiAppearance(readCurrentAppearance(), readSystemDark());
    notifyListeners();
  };
  refresh();

  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const onMediaChange = () => {
    refresh();
  };
  mq?.addEventListener('change', onMediaChange);

  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === UI_APPEARANCE_KEY ||
      event.key === UI_THEME_KEY ||
      LEGACY_THEME_KEYS.includes(event.key as (typeof LEGACY_THEME_KEYS)[number])
    ) {
      refresh();
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    mq?.removeEventListener('change', onMediaChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function syncAppearanceFromSettings(settings?: {
  theme?: string;
  appearance?: unknown;
} | null): ResolvedAppearance {
  if (!readStoredAppearance() && settings) {
    const fromApp = sanitizeAppearance(settings.appearance);
    const fromTheme =
      settings.theme === 'light' || settings.theme === 'dark'
        ? appearanceFromLegacyTheme(settings.theme)
        : null;
    if (fromApp) libraryFallbackAppearance = fromApp;
    else if (fromTheme) libraryFallbackAppearance = fromTheme;
  }
  const resolved = applyUiAppearance(readCurrentAppearance(), readSystemDark());
  notifyListeners();
  return resolved;
}

export async function writeUiAppearance(
  appearance: UiAppearance,
  options?: {persistSettings?: boolean},
): Promise<ResolvedAppearance> {
  const clean = sanitizeAppearance(appearance) || DEFAULT_APPEARANCE;
  const resolved = applyUiAppearance(clean, readSystemDark());
  try {
    localStorage.setItem(UI_APPEARANCE_KEY, JSON.stringify(clean));
    localStorage.setItem(UI_THEME_KEY, resolved.isDark ? 'dark' : 'light');
  } catch {
    // Ignore storage quota / privacy failures.
  }
  notifyListeners();
  if (options?.persistSettings) {
    try {
      await atlasJson('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          appearance: clean,
          theme: clean.mode,
        }),
      });
    } catch {
      // Local personal preference remains applied.
    }
  }
  return resolved;
}

export async function resetUiAppearance(options?: {
  persistSettings?: boolean;
}): Promise<ResolvedAppearance> {
  return writeUiAppearance(DEFAULT_APPEARANCE, options);
}

/** Legacy helper kept for compatibility: resolves active dark state. */
export async function readUiTheme(options?: {useSettings?: boolean}): Promise<boolean> {
  if (!readStoredAppearance() && options?.useSettings) {
    try {
      const settings = await atlasJson<{theme?: string; appearance?: unknown}>('/api/settings');
      return syncAppearanceFromSettings(settings).isDark;
    } catch {
      // Fall through to current appearance.
    }
  }
  return applyUiAppearance(readCurrentAppearance(), readSystemDark()).isDark;
}

/** Legacy helper kept for compatibility: toggles light/dark while keeping selected palettes. */
export async function writeUiTheme(
  dark: boolean,
  options?: {persistSettings?: boolean},
): Promise<void> {
  const current = readCurrentAppearance();
  await writeUiAppearance({...current, mode: dark ? 'dark' : 'light'}, options);
}
