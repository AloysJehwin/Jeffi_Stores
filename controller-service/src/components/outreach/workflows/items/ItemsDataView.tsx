'use client'

import { useMemo } from 'react'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { Item } from '@controller/lib/outreach/workflows/items/types'
import JsonView from '../ndv/JsonView'
import SchemaView from '../ndv/SchemaView'
import { schemaRows } from '../ndv/data'
import { NDV_MIME, tokenFor } from './drag'
import { IT } from './text'

export type DataView = 'schema' | 'table' | 'json'
type Seg = string | number
type Pick = (root: string, segments: Seg[]) => void

const MAX_ROWS = 50
const MAX_COLS = 12
const MAX_JSON = 20

const cell = (v: unknown): string => {
  if (v == null) return ''
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > 80 ? `${s.slice(0, 79)}…` : s
}

/** The fields of the first items merged into one object, the first item's value winning: the schema every item shares. */
export const mergedJson = (items: readonly Item[]): Record<string, unknown> => Object.assign({}, ...items.slice(0, 20).map(i => i.json).reverse())

export function ViewTabs({ view, onView }: { view: DataView; onView: (v: DataView) => void }) {
  return <SegmentedControl ariaLabel="View" value={view} onChange={onView} options={[{ value: 'schema', label: IT.schema }, { value: 'table', label: IT.table }, { value: 'json', label: IT.json }]} />
}

function ItemsTable({ items, root, onPick }: { items: readonly Item[]; root: string; onPick?: Pick }) {
  const rows = items.slice(0, MAX_ROWS)
  const cols = [...new Set(rows.slice(0, 20).flatMap(r => Object.keys(r.json)))].slice(0, MAX_COLS)
  return (
    <div className="overflow-auto" data-testid="items-table">
      <table className="w-full border-collapse text-start text-[11px]">
        <thead>
          <tr>
            <th className="border-b border-border-default px-1.5 py-1 font-normal text-foreground-muted">#</th>
            {cols.map(c => (
              <th key={c} className="border-b border-border-default p-0 font-mono font-medium text-foreground">
                <button
                  type="button"
                  draggable
                  title={tokenFor(root, [c])}
                  className="w-full cursor-grab px-1.5 py-1 max-md:min-h-control text-start hover:bg-surface-secondary"
                  onDragStart={e => {
                    e.dataTransfer.setData(NDV_MIME, JSON.stringify({ root, segments: [c] }))
                    e.dataTransfer.setData('text/plain', tokenFor(root, [c]))
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  onClick={() => onPick?.(root, [c])}
                >
                  {c}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="border-b border-border-default px-1.5 py-1 text-foreground-muted">{i}</td>
              {cols.map(c => (
                <td key={c} className="border-b border-border-default px-1.5 py-1 font-mono text-foreground-secondary">{cell(r.json[c])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {items.length > MAX_ROWS && <p className="mt-1 text-[11px] text-foreground-muted">{`Showing ${MAX_ROWS} of ${items.length} items`}</p>}
    </div>
  )
}

/** Items as Schema, Table or JSON. Fields drag (and click) with `root`: 'json' for the direct parent, 'node:<Name>' otherwise. */
export default function ItemsDataView({ items, view, root = 'json', onPick }: { items: readonly Item[]; view: DataView; root?: string; onPick?: Pick }) {
  const rows = useMemo(() => (view === 'schema' ? schemaRows(mergedJson(items)) : []), [items, view])
  if (view === 'table') return <ItemsTable items={items} root={root} onPick={onPick} />
  if (view === 'json') {
    return (
      <div className="space-y-2" data-testid="items-json">
        {items.slice(0, MAX_JSON).map((it, i) => (
          <div key={i}>
            <p className="text-[10px] text-foreground-muted">{`${IT.item} ${i}`}</p>
            <JsonView value={it.json} root={root} onPick={onPick} />
          </div>
        ))}
        {items.length > MAX_JSON && <p className="text-[11px] text-foreground-muted">{`Showing ${MAX_JSON} of ${items.length} items`}</p>}
      </div>
    )
  }
  return <SchemaView rows={rows} root={root} onPick={onPick} empty="The items have no fields." />
}
