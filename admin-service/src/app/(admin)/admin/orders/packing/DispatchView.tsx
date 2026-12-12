'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import type { DispatchRow } from '@/lib/packing/dispatch'
import type { DispatchStage } from '@/lib/packing/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import Conveyor from './Conveyor'
import UndoToast, { type ToastState } from './UndoToast'
import { call, moveOrder, packingUrl, printUrl } from './packing-api'
import type { ScanHandler } from './BenchView'

// i18n-keys: admin.packing.dispatch.columns.*

const STAGES: DispatchStage[] = ['packed', 'labelled', 'awaiting_pickup', 'handed_over']
const btn = 'inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50'

export default function DispatchView({ warehouseId, registerScan }: { warehouseId: string; registerScan: (fn: ScanHandler | null) => void }) {
  const t = useTranslations('admin.packing')
  const canWrite = useCanWrite('packing:write')
  const [rows, setRows] = useState<DispatchRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [scanMode, setScanMode] = useState(false)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const say = useCallback((title: string, tone?: ToastState['tone']) => setToast({ id: Date.now(), title, tone }), [])

  const load = useCallback(async () => {
    try {
      const r = await call(packingUrl.dispatch(warehouseId))
      if (r.ok) setRows(r.data.rows ?? [])
    } finally {
      setLoaded(true)
    }
  }, [warehouseId])
  useEffect(() => {
    setLoaded(false)
    load()
  }, [load])

  async function stage(row: DispatchRow, to: Exclude<DispatchStage, 'packed'>) {
    const r = await call(packingUrl.stage(row.sessionId), { method: 'POST', json: { stage: to } })
    if (!r.ok) say(r.error ?? t('errors.generic'), 'error')
    return r.ok
  }

  async function act(row: DispatchRow, what: 'book' | 'label' | 'awaiting' | 'handover') {
    setBusy(row.sessionId)
    try {
      if (what === 'book') {
        const r = await call(packingUrl.book(row.sessionId), { method: 'POST' })
        say(r.ok ? t('dispatch.booked', { awb: r.data.awb ?? '' }) : r.error ?? t('errors.generic'), r.ok ? undefined : 'error')
      } else if (what === 'label') {
        window.open(printUrl.label(row.orderId), '_blank')
        if (await stage(row, 'labelled')) say(t('dispatch.labelled', { order: row.orderNumber }))
      } else if (what === 'awaiting') {
        if (await stage(row, 'awaiting_pickup')) say(t('dispatch.awaiting', { order: row.orderNumber }))
      } else if (await stage(row, 'handed_over')) {
        // Shipping notifications and the status history belong to the order PATCH, not to the station.
        if (row.orderStatus !== 'shipped' && row.orderStatus !== 'delivered') {
          const m = await moveOrder(row.orderId, 'shipped')
          if (!m.ok) say(m.error ?? t('errors.generic'), 'error')
          else say(t('dispatch.handedOver', { order: row.orderNumber }))
        } else say(t('dispatch.handedOver', { order: row.orderNumber }))
      }
      await load()
    } finally {
      setBusy(null)
    }
  }

  const handleScan = useCallback(
    async (raw: string) => {
      const code = raw.trim().toLowerCase()
      const row = rowsRef.current.find(r => r.stage !== 'handed_over' && (r.orderNumber.toLowerCase() === code || r.awbs.some(a => a.toLowerCase() === code)))
      if (!row) return say(t('dispatch.scanUnknown', { code: raw.trim() }), 'warn')
      setFocusId(row.sessionId)
      if (scanMode) await act(row, 'handover')
    },
    [scanMode, warehouseId] // eslint-disable-line react-hooks/exhaustive-deps
  )
  useEffect(() => {
    registerScan(handleScan)
    return () => registerScan(null)
  }, [registerScan, handleScan])

  const by = useMemo(() => Object.fromEntries(STAGES.map(s => [s, rows.filter(r => r.stage === s)])) as Record<DispatchStage, DispatchRow[]>, [rows])
  const oldest = rows.filter(r => r.stage === 'packed' && r.packedAt).sort((a, b) => +new Date(a.packedAt!) - +new Date(b.packedAt!))[0]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!loaded ? <Sk className="h-4 w-56" /> : <p className="text-sm text-foreground-muted">{t('dispatch.summary', { count: by.packed.length + by.labelled.length, since: oldest ? new Date(oldest.packedAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-' })}</p>}
        <button type="button" disabled={!canWrite} onClick={() => setScanMode(m => !m)} aria-pressed={scanMode} className={`inline-flex h-control items-center gap-2 rounded-lg px-4 text-sm font-medium ${scanMode ? 'bg-accent-500 text-white' : 'bg-zinc-900 text-white hover:bg-zinc-800'}`}>
          <ScanLine className="h-4 w-4" />
          {scanMode ? t('dispatch.scanOn') : t('dispatch.scanNext')}
        </button>
      </div>
      <Conveyor rows={rows} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {STAGES.map(s => (
          <Card key={s} flush title={<>{t(`dispatch.columns.${s}`)} {loaded && <span className="ml-1 text-xs font-normal normal-case text-foreground-muted">{by[s].length}</span>}</>}>
            {!loaded ? (
              <ul aria-busy="true" aria-label={t(`dispatch.columns.${s}`)}>
                {[0, 1].map(i => (
                  <li key={i} className="space-y-1.5 border-b border-border-default px-3 py-2">
                    <Sk className={`h-3.5 ${i ? 'w-1/2' : 'w-2/3'}`} />
                    <Sk className="h-3 w-1/3" />
                  </li>
                ))}
              </ul>
            ) : by[s].length === 0 ? (
              <p className="p-3 text-xs text-foreground-muted">{t('dispatch.columnEmpty')}</p>
            ) : (
              groups(by[s]).map(([label, list]) => (
                <div key={label}>
                  <p className="bg-surface-secondary px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-foreground-muted">{label || t('dispatch.unbooked')}</p>
                  <ul>
                    {list.map(r => (
                      <li key={r.sessionId} className={`flex items-center justify-between gap-2 border-b border-border-default px-3 py-2 ${focusId === r.sessionId ? 'bg-accent-500/10' : ''}`}>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {r.orderNumber} <span className="font-normal text-foreground-secondary">{r.customerName}</span>
                          </p>
                          <p className="truncate font-mono text-xs text-foreground-muted">{r.awbs.join(', ') || t('dispatch.noAwb')}</p>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          {canWrite && s === 'packed' && (r.awbs.length === 0 ? <button type="button" disabled={busy === r.sessionId} onClick={() => act(r, 'book')} className={btn}>{t('dispatch.book')}</button> : <button type="button" disabled={busy === r.sessionId} onClick={() => act(r, 'label')} className={btn}>{t('dispatch.printLabel')}</button>)}
                          {canWrite && s === 'labelled' && <button type="button" disabled={busy === r.sessionId} onClick={() => act(r, 'awaiting')} className={btn}>{t('dispatch.markAwaiting')}</button>}
                          {canWrite && (s === 'labelled' || s === 'awaiting_pickup') && <button type="button" disabled={busy === r.sessionId} onClick={() => act(r, 'handover')} className={btn}>{t('dispatch.handOver')}</button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </Card>
        ))}
      </div>
      <UndoToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function groups(rows: DispatchRow[]): [string, DispatchRow[]][] {
  const m = new Map<string, DispatchRow[]>()
  for (const r of rows) {
    const k = [r.provider, r.warehouseName].filter(Boolean).join(' · ')
    m.set(k, [...(m.get(k) ?? []), r])
  }
  return [...m.entries()]
}
