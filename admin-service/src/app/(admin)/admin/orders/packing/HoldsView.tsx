'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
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
  const [reassign, setReassign] = useState<string | null>(null)
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  const load = useCallback(async () => {
    const r = await call(packingUrl.holds(warehouseId))
    if (r.ok) setRows(r.data.rows ?? [])
    setLoaded(true)
  }, [warehouseId])
  useEffect(() => {
    load()
  }, [load])

  async function run(row: HoldRow, what: 'release' | 'cancel' | 'reassign', to?: string) {
    const r =
      what === 'release' ? await call(packingUrl.hold(row.sessionId), { method: 'DELETE' })
      : what === 'cancel' ? await call(packingUrl.session(row.sessionId), { method: 'DELETE' })
      : await call(packingUrl.reassign(row.sessionId), { method: 'POST', json: { warehouseId: to } })
    setToast({ id: Date.now(), title: r.ok ? t(`holds.done.${what}`, { order: row.orderNumber }) : r.error ?? t('errors.generic'), tone: r.ok ? undefined : 'error' })
    setReassign(null)
    setConfirmCancel(null)
    await load()
  }

  if (loaded && rows.length === 0) return <p className="rounded-xl border border-border-default bg-surface-elevated p-8 text-center text-sm text-foreground-muted">{t('holds.empty')}</p>
  return (
    <div className="space-y-2">
      {rows.map(r => (
        <article key={r.sessionId} className="rounded-xl border border-border-default bg-surface-elevated p-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                {r.orderNumber} <span className="font-normal text-foreground-secondary">{r.customerName}</span>
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                {r.reason && <span className={badgeCls('amber')}>{t(`hold.reasons.${r.reason}`)}</span>}
                <span>{t('holds.age', { age: ageLabel(r.ageMinutes) })}</span>
                {r.packerName && <span>{t('holds.by', { name: r.packerName })}</span>}
                {r.taskId && (
                  <Link href="/admin/tasks" className="text-accent-600 hover:underline">
                    {t('holds.task')}
                  </Link>
                )}
              </p>
              {r.note && <p className="mt-1 text-sm text-foreground-secondary break-words">{r.note}</p>}
            </div>
            {canWrite && <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => run(r, 'release')} className={btn}>{t('holds.release')}</button>
              <button type="button" onClick={() => setReassign(reassign === r.sessionId ? null : r.sessionId)} aria-expanded={reassign === r.sessionId} className={btn}>{t('holds.reassign')}</button>
              {confirmCancel === r.sessionId ? (
                <button type="button" onClick={() => run(r, 'cancel')} className="inline-flex h-control items-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700">{t('holds.confirmCancel')}</button>
              ) : (
                <button type="button" onClick={() => setConfirmCancel(r.sessionId)} className={btn}>{t('holds.cancel')}</button>
              )}
            </div>}
          </div>
          {canWrite && reassign === r.sessionId && (
            <ul className="mt-2 flex flex-wrap gap-2 border-t border-border-default pt-2">
              {warehouses.filter(w => w.id !== r.warehouseId).map(w => (
                <li key={w.id}>
                  <button type="button" onClick={() => run(r, 'reassign', w.id)} className={btn}>{w.name}</button>
                </li>
              ))}
              {warehouses.length < 2 && <li className="text-xs text-foreground-muted">{t('holds.noOtherWarehouse')}</li>}
            </ul>
          )}
        </article>
      ))}
      <UndoToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
