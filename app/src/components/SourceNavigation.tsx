'use client';
import React, { createContext, useContext, useState } from 'react';
import { FileCode2 } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { Tooltip } from './Tooltip';
import { Button } from './ui/controls';

export type SourceLocation = {
  docId: string;
  line: number;
  endLine: number;
  column?: number;
  block?: string;
};
export type Navigation = { base?: number; split: boolean; go: (line: number, column?: number) => void };
export const SourceNavigation = createContext<Navigation | null>(null);
export function FenceNavigation({ line, children }: { line: number; children: React.ReactNode }) {
  const parent = useContext(SourceNavigation);
  return (
    <SourceNavigation.Provider
      value={parent && { base: line, split: parent.split, go: (n, col) => parent.go(line + n, col) }}
    >
      {children}
    </SourceNavigation.Provider>
  );
}
export function useSourceAction(source: string) {
  const nav = useContext(SourceNavigation);
  const { t } = useLocale();
  const [target, setTarget] = useState({ line: 1, column: 1, label: '', source });
  const current = target.source === source ? target : { line: 1, column: 1, label: '' };
  const label = t('editor.goSource') + (current.label ? ' · ' + current.label : '');
  return {
    base: nav?.base || 0,
    split: nav?.split,
    select(line: number, name: string, direct = true, column = 1) {
      if (!nav) return;
      setTarget({ line, column, label: name, source });
      if (nav.split && direct) nav.go(line, column);
    },
    action: nav ? (
      <Tooltip content={label}>
        <Button
          className="preview-action-btn source-action"
          aria-label={label}
          onClick={() => nav.go(current.line, current.column)}
        >
          <FileCode2 size={15} />
          {t('editor.goSource')}
        </Button>
      </Tooltip>
    ) : null,
  };
}
export const lineOf = (el: HTMLElement) => Number(el.dataset.sourceLine);
export function closestBlock(root: HTMLElement, line: number) {
  let previous: HTMLElement | undefined, first: HTMLElement | undefined, match: HTMLElement | undefined;
  for (const node of root.querySelectorAll<HTMLElement>('[data-source-line]')) {
    const start = lineOf(node);
    first ??= node;
    if (start <= line && (!previous || start >= lineOf(previous))) previous = node;
    if (
      start <= line &&
      line <= Number(node.dataset.sourceEnd || start) &&
      (!match || start >= lineOf(match))
    )
      match = node;
  }
  return match || previous || first;
}
