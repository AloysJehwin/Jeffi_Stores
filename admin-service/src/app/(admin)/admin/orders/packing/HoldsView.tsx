'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Card, fieldInputCls } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { badgeCls } from '@/components/admin/kit/tones'
import type { HoldRow } from '@/lib/packing/holds'
import type { PackWarehouse } from '@/lib/packing/queue'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import UndoToast, { type ToastState } from './UndoToast'
import { ageLabel, call, packingUrl } from './packing-api'

// i18n-keys: admin.packing.holds.done.*
// i18n-keys: admin.packing.hold.reasons.*

const btn = 'inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50'

export default function HoldsView({ warehouseId, warehouses }: { warehouseId: string; warehouses: PackWarehouse[] }) {
  const t = useTranslations('admin.packing')
  const canWrite = useCanWrite('packing:write')
  const [rows, setRows] = useState<HoldRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selId, setSelId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [reassign, setReassign] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  const load = useCallback(async () => {
    const r = await call(packingUrl.holds(warehouseId))
    if (r.ok) setRows(r.data.rows ?? [])
    setLoaded(true)
  }, [warehouseId])
  useEffect(() => {
    load()
  }, [load])

  const reason = (r: HoldRow) => (r.reason ? t(`hold.reasons.${r.reason}`) : '')
  const needle = query.trim().toLowerCase()
  const shown = useMemo(
    () => (needle ? rows.filter(r => [r.orderNumber, r.customerName, r.note, reason(r)].some(v => (v || '').toLowerCase().includes(needle))) : rows),
    [rows, needle] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const sel = rows.find(r => r.sessionId === selId) ?? shown[0] ?? null

  function select(id: string) {
    setSelId(id)
    setReassign(false)
    setConfirmCancel(false)
  }

  async function run(row: HoldRow, what: 'release' | 'cancel' | 'reassign', to?: string) {
    const r =
      what === 'release' ? await call(packingUrl.hold(row.sessionId), { method: 'DELETE' })
      : what === 'cancel' ? await call(packingUrl.session(row.sessionId), { method: 'DELETE' })
      : await call(packingUrl.reassign(row.sessionId), { method: 'POST', json: { warehouseId: to } })
    setToast({ id: Date.now(), title: r.ok ? t(`holds.done.${what}`, { order: row.orderNumber }) : r.error ?? t('errors.generic'), tone: r.ok ? undefined : 'error' })
    setReassign(false)
    setConfirmCancel(false)
    await load()
  }

  if (loaded && rows.length === 0) return <Card><p className="py-4 text-center text-sm text-foreground-muted">{t('holds.empty')}</p></Card>
  // The message templates split: held orders scroll on the left, the chosen one with its actions on the right.
  return (
    <div className="grid grid-cols-1 gap-5 lg:h-full lg:min-h-[28rem] lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
        <div className="space-y-2 border-b border-border-default p-3">
          <h2 className="text-sm font-semibold text-foreground">
            {t('tabs.hold')} <span className="ml-1 text-xs font-normal tabular-nums text-foreground-muted">{rows.length}</span>
          </h2>
          <input className={fieldInputCls} value={query} onChange={e => setQuery(e.target.value)} placeholder={t('holds.filter')} aria-label={t('holds.filter')} />
        </div>
        <ul className="admin-pane max-h-96 overflow-y-auto lg:max-h-none lg:flex-1">
          {!loaded &&
            Array.from({ length: 5 }).map((_, i) => (
              <li key={i} className="space-y-2 border-b border-border-default px-4 py-3">
                <Sk className="h-3.5 w-2/3" />
                <Sk className="h-3 w-1/3" />
              </li>
            ))}
          {loaded && shown.length === 0 && <li className="p-4 text-sm text-foreground-muted">{t('queue.noMatch')}</li>}
          {shown.map(r => {
            const active = r.sessionId === sel?.sessionId
            return (
              <li key={r.sessionId}>
                <button
                  type="button"
                  onClick={() => select(r.sessionId)}
                  aria-current={active || undefined}
                  className={`w-full border-b border-l-2 border-b-border-default px-4 py-3 text-left transition-colors ${active ? 'border-l-accent-500 bg-surface-secondary' : 'border-l-transparent hover:bg-surface-secondary/60'}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-sm font-medium text-foreground">{r.orderNumber}</span>
                    <span className="shrink-0 text-xs tabular-nums text-foreground-muted">{ageLabel(r.ageMinutes)}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-foreground-secondary">{r.customerName}</span>
                  {r.reason && <span className={`mt-1 inline-block ${badgeCls('amber')}`}>{reason(r)}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      </aside>

      <section className="admin-pane min-w-0 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 lg:min-h-0">
        {!sel ? (
          <div className="py-16 text-center text-sm text-foreground-muted">{loaded ? t('holds.empty') : null}</div>
        ) : (
          <div className="space-y-5">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('holds.age', { age: ageLabel(sel.ageMinutes) })}</p>
              <p className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold text-foreground">
                <span className="font-mono">{sel.orderNumber}</span>
                <span className="truncate font-normal text-foreground-secondary">{sel.customerName}</span>
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                {sel.packerName && <span>{t('holds.by', { name: sel.packerName })}</span>}
                {sel.taskId && (
                  <Link href="/admin/tasks" className="text-accent-600 hover:underline">
                    {t('holds.task')}
                  </Link>
                )}
              </p>
            </div>
            {sel.note && <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm text-foreground-secondary break-words">{sel.note}</p>}
            {canWrite && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => run(sel, 'release')} className={btn}>{t('holds.release')}</button>
                  <button type="button" onClick={() => setReassign(o => !o)} aria-expanded={reassign} className={btn}>{t('holds.reassign')}</button>
                  {confirmCancel ? (
                    <button type="button" onClick={() => run(sel, 'cancel')} className="inline-flex h-control items-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700">{t('holds.confirmCancel')}</button>
                  ) : (
                    <button type="button" onClick={() => setConfirmCancel(true)} className={btn}>{t('holds.cancel')}</button>
                  )}
                </div>
                {reassign && (
                  <ul className="flex flex-wrap gap-2 border-t border-border-default pt-2">
                    {warehouses.filter(w => w.id !== sel.warehouseId).map(w => (
                      <li key={w.id}>
                        <button type="button" onClick={() => run(sel, 'reassign', w.id)} className={btn}>{w.name}</button>
                      </li>
                    ))}
                    {warehouses.length < 2 && <li className="text-xs text-foreground-muted">{t('holds.noOtherWarehouse')}</li>}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </section>
      <UndoToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
