'use client';

import {BookOpen} from 'lucide-react';
import {useLocale} from './LocaleProvider';
import {Tooltip} from './Tooltip';
import {BrandVersionChip} from './UpdateNoticeProvider';

export default function AppBrand({subtitle}: {subtitle?: string}) {
  const {t} = useLocale();
  return (
    <div className="brand-side">
      <Tooltip content={t('common.home')}>
        <a
          href="/workspace"
          className="brand"
          aria-label={t('common.home')}
        >
          <span className="brand-mark">
            <BookOpen size={21} />
          </span>
          <span className="brand-copy">
            <strong>{t('brand.title')}</strong>
            <small>{subtitle || t('brand.tagline')}</small>
          </span>
        </a>
      </Tooltip>
      <BrandVersionChip />
    </div>
  );
}
