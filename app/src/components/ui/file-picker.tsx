'use client';
import React, { useRef, useState } from 'react';
import { FileUp, FileCheck2, X } from 'lucide-react';
import { formatBytes } from '@/lib/backup-policy';
import { useLocale } from '../LocaleProvider';
import { Tooltip } from '../Tooltip';
import { Button, IconButton } from './controls';
import './file-picker.css';

export function FilePicker({ file, stored, accept, hint, chooseLabel, inputRef, disabled, onChange }: {
  file: File | null;
  stored?: Pick<File, 'name' | 'size'>;
  accept?: string;
  hint: string;
  chooseLabel?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  onChange: (file: File | null) => void;
}) {
  const { t } = useLocale();
  const localInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? localInput;
  const trigger = useRef<HTMLButtonElement>(null);
  const [dragging, setDragging] = useState(false);
  const current = file ?? stored;
  const action = current ? t('common.replaceFile') : chooseLabel ?? t('common.chooseFile');
  return (
    <div
      className="ui-file-picker"
      data-dragging={dragging}
      data-filled={!!current}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (trigger.current?.matches(':disabled') || !e.dataTransfer.types.includes('Files')) return;
        e.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragging(false);
        if (trigger.current?.matches(':disabled')) return;
        const files = e.dataTransfer.files;
        if (files.length !== 1) return;
        const file = files[0];
        const matches = accept?.split(',').some(type =>
          type.startsWith('.') ? file.name.toLowerCase().endsWith(type) : file.type === type,
        );
        if (!accept || matches) onChange(file);
      }}
    >
      <input
        hidden
        ref={input}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const selected = e.target.files?.[0];
          if (selected) onChange(selected);
          e.target.value = '';
        }}
      />
      <Button className="ui-file-picker-trigger" disabled={disabled} ref={trigger} onClick={() => input.current?.click()}>
        <span className="ui-file-symbol">
          {current ? <FileCheck2 size={20} /> : <FileUp size={20} />}
        </span>
        <span className="ui-file-picker-info" aria-live="polite">
          <strong>{current ? current.name : t('common.dropFile')}</strong>
          <small>{current ? formatBytes(current.size) : hint}</small>
        </span>
        <span className="ui-file-picker-action">{action}</span>
      </Button>
      {file && (
        <Tooltip content={t('common.remove')}>
          <IconButton disabled={disabled} label={t('common.remove')} onClick={() => {
            onChange(null);
            trigger.current?.focus();
          }}>
            <X size={16} />
          </IconButton>
        </Tooltip>
      )}
    </div>
  );
}
