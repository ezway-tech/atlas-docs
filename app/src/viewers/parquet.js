import { parquetReadObjects, parquetMetadataAsync, parquetSchema } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { grid } from './dom';
export async function render({ bytes: file }) {
  const metadata = await parquetMetadataAsync(file);
  const columns = parquetSchema(metadata).children.map((c) => c.element.name);
  const total = Number(metadata.num_rows);
  async function rows(start, end) {
    const items = await parquetReadObjects({
      file,
      metadata,
      compressors,
      rowStart: start,
      rowEnd: Math.min(total, end),
    });
    return items.map((row) => columns.map((c) => row[c]));
  }
  grid(columns, async (offset, count, term) => {
    if (!term) return rows(offset, offset + count);
    const matches = [];
    let skipped = 0;
    for (let i = 0; i < total && matches.length < count; i += 2048) {
      for (const row of await rows(i, i + 2048)) {
        if (
          row.some((cell) =>
            String(cell ?? '')
              .toLowerCase()
              .includes(term.toLowerCase()),
          ) &&
          skipped++ >= offset
        )
          matches.push(row);
        if (matches.length === count) break;
      }
    }
    return matches;
  });
}
