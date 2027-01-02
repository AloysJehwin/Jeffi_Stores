'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { fitLabel } from './fit-label'
import type { BulkAction } from './data-table'

function BulkButton<T>({ a, rows, done }: { a: BulkAction<T>; rows: T[]; done: () => void }) {
  const confirm = useConfirm()
  const allowed = useCanWrite(a.scope ?? 'none')
  const [busy, setBusy] = useState(false)
  const { label, full } = fitLabel(a.label)
  return (
    <button
      type="button"
      title={full}
      disabled={busy || (!!a.scope && !allowed)}
      onClick={async () => {
        const message = typeof a.confirm === 'function' ? a.confirm(rows) : a.confirm
        if (message && !(await confirm({ message, variant: a.danger ? 'danger' : 'default' }))) return
        setBusy(true)
        try {
          if ((await a.onRun(rows)) !== false) done()
        } finally {
          setBusy(false)
        }
      }}
      className={`control-sm whitespace-nowrap border disabled:opacity-50 ${full ? 'min-w-0 max-w-full ' : ''}${a.danger ? 'border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10' : 'border-border-default text-foreground hover:bg-surface-secondary'}`}
    >
      {a.icon}
      {label}
    </button>
  )
}

/** The ticked rows' bar: how many (those the actions get), the bulk actions, Clear. `below` (phones): after the list,
 *  stuck to the bottom of the screen and clear of the assistant's button, so a first tick never moves the cards; its
 *  actions are one row that scrolls sideways, so the bar stays two lines high. */
export function SelectionBar<T>({ actions, rows, total, clear, below }: {
  actions: BulkAction<T>[]
  /** The ticked rows the actions get. */
  rows: T[]
  /** Rows loaded. */
  total: number
  clear: () => void
  below: boolean
}) {
  const t = useTranslations('admin.kit')
  const place = below ? 'sticky bottom-0 z-10 me-[var(--dock-offset,0px)] bg-surface-elevated pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-lg' : 'bg-accent-500/5'
  return (
    <div data-selection-bar="" className={`flex flex-wrap items-center gap-2 rounded-lg border border-accent-500/40 px-3 py-2 text-sm ${place}`}>
      <span className="font-medium text-foreground">
        {t.rich('table.selected', { count: rows.length, total, m: c => <span className="font-normal text-foreground-muted">{c}</span> })}
      </span>
      <div className={below ? 'order-last flex w-full gap-2 overflow-x-auto [scrollbar-width:none] [&>button]:shrink-0' : 'contents'}>
        {actions.filter(a => !a.when || a.when(rows)).map(a => (
          <BulkButton key={a.key} a={a} rows={rows} done={clear} />
        ))}
      </div>
      <button type="button" onClick={clear} className={`ms-auto text-xs text-foreground-muted hover:text-foreground ${below ? 'relative hit-44' : ''}`}>
        {t('table.clearSelection')}
      </button>
    </div>
  )
}
