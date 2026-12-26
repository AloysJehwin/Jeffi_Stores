'use client'

import { useTranslations } from 'next-intl'
import { NDV_MIME, tokenFor, type SchemaRow } from './data'

/**
 * Field names and types, one row each. A row drags onto a field (its token is the drag data) and a click inserts it into
 * the field that was focused last, for the keyboard.
 */
export default function SchemaView({ rows, root, prefix = [], onPick, empty }: {
  rows: readonly SchemaRow[]
  /** trigger, vars, contact or nodes. */
  root: string
  /** Segments between the root and the rows' own paths (the node id for nodes). */
  prefix?: (string | number)[]
  onPick?: (root: string, segments: (string | number)[]) => void
  empty?: string
}) {
  const t = useTranslations('controller.workflows')
  if (!rows.length) return <p className="text-[11px] text-foreground-muted">{empty ?? t('ndv.nothingToShow')}</p>
  return (
    <ul className="space-y-0.5" data-testid="schema-view">
      {rows.map(r => {
        const segments = [...prefix, ...r.segments]
        const label = String(r.segments[r.segments.length - 1])
        const text = tokenFor(root, segments, false)
        const shown = r.items === undefined ? (r.preview ?? r.help) : t('ndv.items', { count: r.items })
        return (
          <li key={segments.join('.')} style={{ paddingLeft: r.depth * 12 }}>
            <button
              type="button"
              draggable
              aria-label={t('ndv.insertPath', { path: text })}
              title={r.help ?? text}
              data-path={segments.join('.')}
              className="flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-start hover:bg-surface-secondary"
              onDragStart={e => {
                e.dataTransfer.setData(NDV_MIME, JSON.stringify({ root, segments }))
                e.dataTransfer.setData('text/plain', text)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onClick={() => onPick?.(root, segments)}
            >
              <span className="max-w-[60%] shrink-0 break-all font-mono text-[11px] text-foreground">{label}</span>
              <span className="shrink-0 rounded bg-surface-secondary px-1 text-[10px] text-foreground-muted">{r.type}</span>
              {shown && <span className="min-w-0 truncate text-[11px] text-foreground-muted">{shown}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
