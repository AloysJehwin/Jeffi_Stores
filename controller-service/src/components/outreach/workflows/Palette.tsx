'use client'

import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { inputCls } from '@/components/admin/kit/core'
import { NODE_CATEGORIES } from '@controller/lib/outreach/workflows/node-manifest'
import { CATEGORY_ICON, CATEGORY_LABEL, CATEGORY_STYLE, paletteEntries } from './graph-utils'

export const DRAG_TYPE = 'application/x-wf-node'

/** The node types by category. The search sits in the field, its matches listed right under it; click or drag to add. */
export default function Palette({ onAdd, disabled }: { onAdd: (type: string) => void; disabled?: boolean }) {
  const [q, setQ] = useState('')
  const entries = useMemo(() => paletteEntries(), [])
  const t = q.trim().toLowerCase()
  const match = (e: (typeof entries)[number]) => !t || e.label.toLowerCase().includes(t) || e.type.includes(t) || e.description.toLowerCase().includes(t)
  return (
    <div className="space-y-3" data-testid="palette">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" aria-hidden />
        <input aria-label="Search nodes" className={`${inputCls} pl-8`} placeholder="Search nodes…" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {NODE_CATEGORIES.map(cat => {
        const list = entries.filter(e => e.category === cat && match(e))
        if (!list.length) return null
        const Icon = CATEGORY_ICON[cat]
        return (
          <section key={cat}>
            <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{CATEGORY_LABEL[cat]}</h3>
            <ul className="space-y-1">
              {list.map(e => (
                <li key={e.type}>
                  <button
                    type="button"
                    draggable={!disabled}
                    disabled={disabled}
                    title={[e.label, e.description].filter(Boolean).join(': ')}
                    onDragStart={ev => {
                      ev.dataTransfer.setData(DRAG_TYPE, e.type)
                      ev.dataTransfer.effectAllowed = 'move'
                    }}
                    onClick={() => onAdd(e.type)}
                    className="flex w-full items-center gap-2 rounded-md border border-border-default bg-surface px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface-secondary disabled:opacity-50"
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[cat].tile}`}>
                      <Icon size={12} aria-hidden />
                    </span>
                    <span className="truncate">{e.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {t && !entries.some(match) && <p className="text-xs text-foreground-muted">No node matches.</p>}
    </div>
  )
}
