'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronRight, PackageCheck, ScanLine } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import type { DispatchRow } from '@/lib/packing/dispatch'
import type { DispatchStage } from '@/lib/packing/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { TrackingDialog } from '@admin/app/(admin)/admin/orders/[id]/_components/ManualTracking'
import Conveyor from './Conveyor'
import { ageLabel, call, gramsLabel, moveOrder, packingUrl, printUrl } from './packing-api'
import type { ScanHandler } from './BenchView'
import Ltr from '@/components/ui/Ltr'

// i18n-keys: admin.packing.dispatch.columns.*

const STAGES: DispatchStage[] = ['packed', 'labelled', 'awaiting_pickup', 'handed_over']
const DOT: Record<DispatchStage, string> = { packed: 'bg-sky-500', labelled: 'bg-violet-500', awaiting_pickup: 'bg-amber-500', handed_over: 'bg-emerald-500' }
const btn = 'inline-flex h-control items-center rounded-lg border border-border-default bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-surface-secondary disabled:opacity-50'
const btnMain = 'inline-flex h-control items-center rounded-lg bg-zinc-900 px-2.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white'
const minutesSince = (iso: string | null) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000)) : null)

export default function DispatchView({ warehouseId, registerScan }: { warehouseId: string; registerScan: (fn: ScanHandler | null) => void }) {
  const t = useTranslations('admin.packing')
  const canWrite = useCanWrite('packing:write')
  const india = useStoreIsIndia()
  // Abroad nothing is booked: the order page's tracking dialog, which needs order access.
  const canTrack = useCanWrite('orders:write')
  const [tracking, setTracking] = useState<string | null>(null)
  const [rows, setRows] = useState<DispatchRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [scanMode, setScanMode] = useState(false)
  const [lane, setLane] = useState<DispatchStage>('packed')
  const [focusId, setFocusId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const say = useCallback((title: string, tone?: 'error' | 'warn') => (tone === 'error' ? toast.error : tone === 'warn' ? toast.warning : toast.success)(title), [toast])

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
      setLane(row.stage)
      if (scanMode) await act(row, 'handover')
    },
    [scanMode, warehouseId] // eslint-disable-line react-hooks/exhaustive-deps
  )
  useEffect(() => {
    registerScan(handleScan)
    return () => registerScan(null)
  }, [registerScan, handleScan])

  const by = useMemo(() => Object.fromEntries(STAGES.map(s => [s, rows.filter(r => r.stage === s)])) as Record<DispatchStage, DispatchRow[]>, [rows])
  // Abroad no label is printed here, so that lane shows only for a parcel already in it.
  const stages = india || by.labelled.length ? STAGES : STAGES.filter(s => s !== 'labelled')
  const shown = stages.includes(lane) ? lane : 'packed'
  const waiting = by.packed.length + by.labelled.length + by.awaiting_pickup.length
  const oldest = rows.filter(r => r.stage !== 'handed_over' && r.packedAt).sort((a, b) => +new Date(a.packedAt!) - +new Date(b.packedAt!))[0]

  const actions = (r: DispatchRow, s: DispatchStage) => {
    if (!canWrite || s === 'handed_over') return null
    const off = busy === r.sessionId
    const numbered = s === 'packed' && r.awbs.length > 0
    // The label is the booked courier's: a parcel of the store's own carrier goes straight on.
    const label = numbered && india && !r.ownCarrier
    const ready = s === 'labelled' || (numbered && !label)
    return (
      <div className="mt-2.5 flex flex-wrap justify-end gap-1.5">
        {s === 'packed' && r.awbs.length === 0 && india && <button type="button" disabled={off} onClick={() => act(r, 'book')} className={btnMain}>{t('dispatch.book')}</button>}
        {s === 'packed' && r.awbs.length === 0 && !india && canTrack && <button type="button" disabled={off} onClick={() => setTracking(r.orderId)} className={btnMain}>{t('dispatch.abroad.addTracking')}</button>}
        {label && <button type="button" disabled={off} onClick={() => act(r, 'label')} className={btnMain}>{t('dispatch.printLabel')}</button>}
        {ready && <button type="button" disabled={off} onClick={() => act(r, 'awaiting')} className={btn}>{t('dispatch.markAwaiting')}</button>}
        {(ready || s === 'awaiting_pickup') && <button type="button" disabled={off} onClick={() => act(r, 'handover')} className={btnMain}>{t('dispatch.handOver')}</button>}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-4 sm:p-5">
          <div className="min-w-[10rem]">
            <p className="text-[11px] font-medium uppercase tracking-wide text-foreground-muted">{t('dispatch.waiting')}</p>
            {!loaded ? (
              <div className="mt-1.5 space-y-1.5">
                <Sk className="h-7 w-24" />
                <Sk className="h-3 w-32" />
              </div>
            ) : (
              <>
                <p className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tabular-nums tracking-tight text-foreground">{waiting}</span>
                  <span className="text-sm text-foreground-secondary">{t('dispatch.parcelUnit', { count: waiting })}</span>
                </p>
                <p className="text-xs text-foreground-muted">{oldest ? t('dispatch.oldest', { time: new Date(oldest.packedAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) : t('dispatch.allClear')}</p>
              </>
            )}
          </div>
          <ol aria-label={t('dispatch.stages')} className="-mx-1 flex min-w-0 flex-1 basis-full items-center gap-1 overflow-x-auto px-1 lg:basis-auto">
            {stages.map((s, i) => (
              <li key={s} className="flex shrink-0 items-center gap-1">
                {i > 0 && <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-foreground-muted/60" />}
                <button type="button" onClick={() => setLane(s)} aria-pressed={shown === s} className={`inline-flex h-control items-center gap-2 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${shown === s ? 'bg-surface-secondary text-foreground' : 'text-foreground-secondary hover:bg-surface-secondary/70'}`}>
                  <span aria-hidden className={`h-2 w-2 rounded-full ${DOT[s]}`} />
                  {t(`dispatch.columns.${s}`)}
                  <span className="tabular-nums text-foreground-muted">{loaded ? by[s].length : '-'}</span>
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            disabled={!canWrite}
            onClick={() => setScanMode(m => !m)}
            aria-pressed={scanMode}
            className={`group inline-flex h-11 max-md:h-control shrink-0 items-center gap-3 rounded-xl border px-3.5 text-start transition-colors disabled:opacity-50 ${scanMode ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-border-default bg-surface hover:bg-surface-secondary'}`}
          >
            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${scanMode ? 'bg-emerald-500 text-white' : 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'}`}>
              <ScanLine className="h-4 w-4" />
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-medium text-foreground">{scanMode ? t('dispatch.scanOn') : t('dispatch.scanNext')}</span>
              <span className="block text-[11px] text-foreground-muted">{scanMode ? t('dispatch.scanOnHint') : t('dispatch.scanOffHint')}</span>
            </span>
          </button>
        </div>
        <div className="border-t border-border-default bg-surface-secondary/40 px-4 py-3 sm:px-5">
          <Conveyor rows={rows} armed={scanMode} />
        </div>
      </section>

      <div className={`grid gap-3 md:grid-cols-2 ${stages.length === STAGES.length ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
        {stages.map(s => (
          <section key={s} aria-labelledby={`lane-${s}`} className={`${shown === s ? 'flex' : 'hidden'} min-w-0 flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated md:flex`}>
            <header className="flex items-center gap-2 border-b border-border-default px-3.5 py-2.5">
              <span aria-hidden className={`h-2 w-2 rounded-full ${DOT[s]}`} />
              <h3 id={`lane-${s}`} className="text-sm font-semibold text-foreground">
                {t(`dispatch.columns.${s}`)} {loaded && <span className="ms-1 rounded-full bg-surface-secondary px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-foreground-muted">{by[s].length}</span>}
              </h3>
            </header>
            <div className="admin-pane min-h-[7rem] flex-1 space-y-3 p-2.5 xl:max-h-[34rem] xl:overflow-y-auto">
              {!loaded ? (
                <ul aria-busy="true" aria-label={t(`dispatch.columns.${s}`)} className="space-y-2">
                  {[0, 1].map(i => (
                    <li key={i} className="space-y-1.5 rounded-lg border border-border-default p-3">
                      <Sk className={`h-3.5 ${i ? 'w-1/2' : 'w-2/3'}`} />
                      <Sk className="h-3 w-1/3" />
                    </li>
                  ))}
                </ul>
              ) : by[s].length === 0 ? (
                <p className="flex h-full min-h-[6rem] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border-default text-xs text-foreground-muted">
                  {s === 'handed_over' ? <CheckCircle2 aria-hidden className="h-4 w-4 opacity-60" /> : <PackageCheck aria-hidden className="h-4 w-4 opacity-60" />}
                  {t('dispatch.columnEmpty')}
                </p>
              ) : (
                groups(by[s], india).map(([label, list]) => (
                  <div key={label} className="space-y-1.5">
                    {(label || india) && <p className="px-1 text-[11px] font-medium text-foreground-muted">{label || t('dispatch.unbooked')}</p>}
                    <ul className="space-y-1.5">
                      {list.map(r => {
                        const age = minutesSince(r.packedAt)
                        const done = s === 'handed_over'
                        return (
                          <li key={r.sessionId} className={`rounded-lg border bg-surface p-3 transition-shadow ${focusId === r.sessionId ? 'border-accent-500 ring-2 ring-accent-500/30' : 'border-border-default'}`}>
                            <div className="flex items-baseline justify-between gap-2">
                              <p className={`truncate font-mono text-sm font-medium ${done ? 'text-foreground-secondary' : 'text-foreground'}`}><Ltr>{r.orderNumber}</Ltr></p>
                              {age != null && !done && <span className="shrink-0 text-[11px] tabular-nums text-foreground-muted" title={new Date(r.packedAt!).toLocaleString()}>{ageLabel(age)}</span>}
                              {done && <CheckCircle2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-emerald-500" />}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-foreground-secondary">{[r.customerName, r.city].filter(Boolean).join(' · ')}</p>
                            <div className="mt-2 flex items-baseline justify-between gap-2 text-[11px]">
                              <p className={`min-w-0 truncate font-mono ${r.awbs.length ? 'text-foreground-muted' : 'text-amber-600 dark:text-amber-400'}`}>{r.awbs.join(', ') || (india ? t('dispatch.noAwb') : t('dispatch.abroad.noTracking'))}</p>
                              <p className="shrink-0 whitespace-nowrap text-foreground-muted">{[t('dispatch.boxes', { count: r.packageCount }), gramsLabel(r.weightGrams)].filter(Boolean).join(' · ')}</p>
                            </div>
                            {actions(r, s)}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))
              )}
            </div>
          </section>
        ))}
      </div>
      {tracking && <TrackingDialog orderId={tracking} shipment={null} onClose={() => setTracking(null)} onSaved={load} />}
    </div>
  )
}

function groups(rows: DispatchRow[], india: boolean): [string, DispatchRow[]][] {
  const m = new Map<string, DispatchRow[]>()
  for (const r of rows) {
    // Abroad no courier books the parcel, so the provider (Delhivery when unknown) is left out.
    const k = [india ? r.provider : null, r.warehouseName].filter(Boolean).join(' · ')
    m.set(k, [...(m.get(k) ?? []), r])
  }
  return [...m.entries()]
}
