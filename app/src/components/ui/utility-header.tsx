'use client';
import type { ReactNode, Ref } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { useT } from '../LocaleProvider';
import { Tooltip } from '../Tooltip';
import { IconButton } from './controls';
import './utility-modal.css';

export function UtilityHeader({ icon: Icon, title, headingRef, onClose, busy, children }: {
  icon: LucideIcon;
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  onClose: () => void;
  busy?: boolean;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <header className="utility-header">
      <Icon size={20} aria-hidden="true" />
      <h2 ref={headingRef} tabIndex={-1}>{title}</h2>
      {children}
      <Tooltip content={t('common.close')}>
        <IconButton label={t('common.close')} disabled={busy} onClick={onClose}>
          <X size={17} />
        </IconButton>
      </Tooltip>
    </header>
  );
}
