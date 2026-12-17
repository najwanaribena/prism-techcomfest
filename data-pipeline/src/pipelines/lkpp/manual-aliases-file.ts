// Pure parsing of src/curation/lkpp-manual-aliases.csv (no database), so it can be tested alone.
import { parse } from 'csv-parse/sync';
import { z } from 'zod';

export const MANUAL_ALIASES_FILE = new URL('../../curation/lkpp-manual-aliases.csv', import.meta.url);

const Row = z.object({
  approved: z.string(),
  alias: z.string().min(1),
  alias_kind: z.string(),
  institution_code: z.string().regex(/^[A-Z]{1,3}\d{1,5}$/),
  institution_name: z.string().min(1),
  confidence: z.string(),
  evidence: z.string().min(1),
  note: z.string(),
});
export type ManualAliasRow = z.infer<typeof Row>;

export function parseManualAliases(text: string): ManualAliasRow[] {
  const records = parse(text, { columns: true, comment: '#', skip_empty_lines: true, trim: true }) as unknown[];
  return records.map((r, i) => {
    const parsed = Row.safeParse(r);
    if (!parsed.success) throw new Error(`lkpp-manual-aliases.csv row ${i + 1}: ${parsed.error.issues.map((x) => x.message).join('; ')}`);
    return parsed.data;
  });
}

export const isApproved = (r: ManualAliasRow) => r.approved.toLowerCase() === 'ya';

