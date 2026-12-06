'use client';

import {Check, Monitor, Moon, Sun, X} from 'lucide-react';
import {
  DARK_PALETTES,
  LIGHT_PALETTES,
  UI_SIZE_OPTIONS,
  type DarkPaletteId,
  type LightPaletteId,
  type PaletteDefinition,
  type ThemeMode,
  type UiAppearance,
  useUiAppearance,
  writeUiAppearance,
  resetUiAppearance,
} from '@/lib/ui-theme';
import {Button, IconButton} from './ui/controls';
import {Dialog} from './ui/dialog';
import {ToggleGroup} from './ui/patterns';
import {useLocale} from './LocaleProvider';

function PaletteCard({
  palette,
  selected,
  onSelect,
}: {
  palette: PaletteDefinition;
  selected: boolean;
  onSelect: () => void;
}) {
  const {t} = useLocale();
  const c = palette.tokens;
  return (
    <Button
      type="button"
      className="appearance-palette-card"
      aria-pressed={selected}
      onClick={onSelect}
    >
      <div className="appearance-palette-meta">
        <div className="appearance-palette-title-row">
          <strong>{t(palette.labelKey)}</strong>
          {selected && (
            <span className="appearance-palette-check" aria-hidden="true">
              <Check size={12} />
            </span>
          )}
        </div>
        <small>{t(palette.descKey)}</small>
      </div>
      <div
        className="appearance-swatch-preview"
        aria-hidden="true"
        style={{background: c.bg, borderColor: c.line}}
      >
        <div
          className="appearance-swatch-surface"
          style={{background: c.surface, borderColor: c.line}}
        >
          <div className="appearance-swatch-line">
            <span className="appearance-swatch-text" style={{color: c.ink}}>
              {t('appearance.preview.text')}
            </span>
            <span className="appearance-swatch-muted" style={{color: c.muted}}>
              {t('appearance.preview.muted')}
            </span>
            <span className="appearance-swatch-link" style={{color: c.accent}}>
              {t('appearance.preview.link')}
            </span>
          </div>
          <div
            className="appearance-swatch-selected"
            style={{background: c.accentSoft, color: c.accent}}
          >
            <span>{t('appearance.preview.selected')}</span>
            <span
              className="appearance-swatch-btn"
              style={{background: c.accent, color: c.accentInk}}
            >
              {t('appearance.preview.button')}
            </span>
          </div>
        </div>
      </div>
    </Button>
  );
}

export default function AppearanceDialog({
  open = true,
  onClose,
  persistSettings = false,
}: {
  open?: boolean;
  onClose: () => void;
  persistSettings?: boolean;
}) {
  const {t} = useLocale();
  const {appearance, systemDark} = useUiAppearance();

  const update = (patch: Partial<UiAppearance>) => {
    void writeUiAppearance({...appearance, ...patch}, {persistSettings});
  };

  const modeItems: {value: ThemeMode; label: React.ReactNode}[] = [
    {
      value: 'light',
      label: (
        <>
          <Sun size={14} /> {t('appearance.mode.light')}
        </>
      ),
    },
    {
      value: 'dark',
      label: (
        <>
          <Moon size={14} /> {t('appearance.mode.dark')}
        </>
      ),
    },
    {
      value: 'system',
      label: (
        <>
          <Monitor size={14} /> {t('appearance.mode.system')}
        </>
      ),
    },
  ];

  return (
    <Dialog
      open={open}
      title={t('appearance.dialog.title')}
      closeOnOutside
      onOpenChange={next => {
        if (!next) onClose();
      }}
    >
      <div className="modal appearance-dialog" data-ui-block-shortcuts="">
        <div className="modal-heading">
          <h2>{t('appearance.dialog.title')}</h2>
          <IconButton label={t('common.close')} onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>

        <div className="appearance-body">
          <section className="appearance-section" aria-labelledby="appearance-size-heading">
            <div className="appearance-section-head">
              <h3 id="appearance-size-heading">{t('appearance.section.size')}</h3>
              <small>{t('appearance.section.sizeHint')}</small>
            </div>
            <div
              className="appearance-size-grid"
              role="group"
              aria-labelledby="appearance-size-heading"
            >
              {UI_SIZE_OPTIONS.map(opt => (
                <Button
                  key={opt.id}
                  type="button"
                  className="appearance-size-btn"
                  aria-pressed={appearance.size === opt.id}
                  onClick={() => update({size: opt.id})}
                >
                  <strong>{t(opt.labelKey)}</strong>
                  <span>{opt.percent}%</span>
                </Button>
              ))}
            </div>
          </section>

          <section className="appearance-section" aria-labelledby="appearance-color-heading">
            <div className="appearance-section-head">
              <h3 id="appearance-color-heading">{t('appearance.section.color')}</h3>
              <small>{t('appearance.section.colorHint')}</small>
            </div>

            <div className="appearance-mode-bar">
              <ToggleGroup
                className="appearance-mode-group"
                label={t('appearance.mode.label')}
                value={appearance.mode}
                onValueChange={v => update({mode: v as ThemeMode})}
                items={modeItems}
              />
              {appearance.mode === 'system' && (
                <span className="appearance-system-status">
                  {t(systemDark ? 'appearance.system.currentDark' : 'appearance.system.currentLight')}
                </span>
              )}
            </div>

            <div className="appearance-palette-groups">
              {(appearance.mode === 'light' || appearance.mode === 'system') && (
                <div className="appearance-palette-group">
                  {appearance.mode === 'system' && (
                    <p className="appearance-group-label">{t('appearance.system.lightGroup')}</p>
                  )}
                  <div
                    className="appearance-palette-grid"
                    role="group"
                    aria-label={t('appearance.system.lightGroup')}
                  >
                    {LIGHT_PALETTES.map(palette => (
                      <PaletteCard
                        key={palette.id}
                        palette={palette}
                        selected={appearance.lightPalette === palette.id}
                        onSelect={() => update({lightPalette: palette.id as LightPaletteId})}
                      />
                    ))}
                  </div>
                </div>
              )}

              {(appearance.mode === 'dark' || appearance.mode === 'system') && (
                <div className="appearance-palette-group">
                  {appearance.mode === 'system' && (
                    <p className="appearance-group-label">{t('appearance.system.darkGroup')}</p>
                  )}
                  <div
                    className="appearance-palette-grid"
                    role="group"
                    aria-label={t('appearance.system.darkGroup')}
                  >
                    {DARK_PALETTES.map(palette => (
                      <PaletteCard
                        key={palette.id}
                        palette={palette}
                        selected={appearance.darkPalette === palette.id}
                        onSelect={() => update({darkPalette: palette.id as DarkPaletteId})}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="modal-actions">
          <Button
            variant="ghost"
            onClick={() => {
              void resetUiAppearance({persistSettings});
            }}
          >
            {t('common.reset')}
          </Button>
          <Button variant="primary" onClick={onClose}>
            {t('common.done')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
