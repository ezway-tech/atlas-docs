'use client';

import {Palette} from 'lucide-react';
import {Button} from './ui/controls';
import {useLocale} from './LocaleProvider';

/** Shared top-bar appearance button (same chrome as Help / Language). */
export default function ThemeToggle({
  onOpen,
  disabled,
}: {
  onOpen: () => void;
  disabled?: boolean;
}) {
  const {t} = useLocale();
  const label = t('utilities.menu.appearance');
  return (
    <Button
      className="top-help"
      aria-label={label}
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={onOpen}
    >
      <Palette size={16} />
      <span>{label}</span>
    </Button>
  );
}
