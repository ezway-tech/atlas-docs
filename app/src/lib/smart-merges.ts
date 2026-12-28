import type { CellMerge, HeaderGroup, TableData } from './expandable-table';

export function sharesIds(a: string[], b: string[]) {
  return a.some(id => b.includes(id));
}

export function overlapsMerge(a: CellMerge, b: CellMerge) {
  return sharesIds(a.rows, b.rows) && sharesIds(a.columns, b.columns);
}

export function tableMerges(data: TableData) {
  const rowIds = new Set(data.rows.map(row => row.id));
  const columnIds = new Set(data.columns.map(column => column.id));
  const validIds = (ids: unknown, allowed: Set<string>): ids is string[] =>
    Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length && ids.every(id => allowed.has(id));
  const cellMerges: CellMerge[] = [];
  const headerGroups: HeaderGroup[] = [];
  for (const merge of Array.isArray(data.cellMerges) ? data.cellMerges : []) {
    if (validIds(merge?.rows, rowIds) && validIds(merge?.columns, columnIds) &&
        merge.rows.length * merge.columns.length > 1 && !cellMerges.some(other => overlapsMerge(merge, other))) {
      cellMerges.push(merge);
    }
  }
  for (const group of Array.isArray(data.headerGroups) ? data.headerGroups : []) {
    if (typeof group?.label === 'string' && group.label.trim() && validIds(group.columns, columnIds) &&
        group.columns.length > 1 && !headerGroups.some(other => sharesIds(group.columns, other.columns))) {
      headerGroups.push(group);
    }
  }
  return { cellMerges, headerGroups };
}

export function visibleMerges(
  merges: ReturnType<typeof tableMerges>, rows: string[], columns: string[], pin: string, detailRows: string[],
) {
  const positions = (ids: string[]) => new Map(ids.map((id, i) => [id, i]));
  const rowOrder = positions(rows);
  const columnOrder = positions(columns);
  const contiguous = (ids: string[], order: Map<string, number>) => {
    const start = order.get(ids[0]);
    return start !== undefined && ids.every((id, offset) => order.get(id) === start + offset);
  };
  const visibleColumns = (ids: string[]) => contiguous(ids, columnOrder) && (ids.length === 1 || !ids.includes(pin));
  const details = new Set(detailRows);
  const headers = new Map<string, HeaderGroup>();
  const cells = new Map<string, Map<string, CellMerge>>();
  for (const group of merges.headerGroups) {
    if (visibleColumns(group.columns)) group.columns.forEach(id => headers.set(id, group));
  }
  for (const merge of merges.cellMerges) {
    if (!visibleColumns(merge.columns) || !contiguous(merge.rows, rowOrder) ||
        merge.rows.slice(0, -1).some(id => details.has(id))) continue;
    for (const row of merge.rows) {
      const cellsInRow = cells.get(row) ?? new Map<string, CellMerge>();
      for (const column of merge.columns) cellsInRow.set(column, merge);
      cells.set(row, cellsInRow);
    }
  }
  return { headers, cells };
}
