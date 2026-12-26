'use client'

import { useTranslations } from 'next-intl'

const MAX_ROWS = 50
const MAX_COLS = 8

const cell = (v: unknown): string => {
  if (v == null) return ''
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > 60 ? `${s.slice(0, 59)}…` : s
}

/** True for a list whose items are objects: the only shape the table shows. */
export const isTable = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.length > 0 && v.every(x => x && typeof x === 'object' && !Array.isArray(x))

/** The rows a table shows: the value when it is a list of objects, else such a list inside it (items first). Outputs are objects, so the list is usually a field. */
export function tableRowsOf(v: unknown): Record<string, unknown>[] | null {
  if (isTable(v)) return v
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  return isTable(o.items) ? o.items : (Object.values(o).find(isTable) ?? null)
}

/** A list of objects as rows and columns (the first 50 rows, the first 8 columns). */
export default function TableView({ rows }: { rows: Record<string, unknown>[] }) {
  const t = useTranslations('controller.workflows')
  const cols = [...new Set(rows.slice(0, 20).flatMap(r => Object.keys(r)))].slice(0, MAX_COLS)
  return (
    <div className="overflow-auto" data-testid="table-view">
      <table className="w-full border-collapse text-start text-[11px]">
        <thead>
          <tr>
            {cols.map(c => (
              <th key={c} className="border-b border-border-default px-1.5 py-1 font-mono font-medium text-foreground">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, MAX_ROWS).map((r, i) => (
            <tr key={i}>
              {cols.map(c => (
                <td key={c} className="border-b border-border-default px-1.5 py-1 font-mono text-foreground-secondary">
                  {cell(r[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > MAX_ROWS && <p className="mt-1 text-[11px] text-foreground-muted">{t('ndv.showingRows', { shown: MAX_ROWS, total: rows.length })}</p>}
    </div>
  )
}
