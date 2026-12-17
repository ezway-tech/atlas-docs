'use client';
import { ArrowUpDown, Columns3, ListFilter, Pencil, Plus } from 'lucide-react';
import { Button } from './ui/controls';
import { Tooltip } from './Tooltip';

const icons = { columns: Columns3, filter: ListFilter, sort: ArrowUpDown, add: Plus, batch: Pencil };

export function TableAction({
  action,
  label,
  expanded,
  onClick,
}: {
  action: keyof typeof icons;
  label: string;
  expanded?: boolean;
  onClick: () => void;
}) {
  const Icon = icons[action];
  return (
    <Tooltip content={label}>
      <Button
        className="preview-action-btn table-action"
        aria-label={label}
        aria-expanded={expanded}
        onClick={onClick}
      >
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
      </Button>
    </Tooltip>
  );
}
