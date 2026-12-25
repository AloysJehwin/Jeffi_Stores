'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronDown, Warehouse } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { ListBusy, PageHeader, useListNav } from '@/components/admin/kit'
import Popover from '@/components/ui/Popover'
import type { PackWarehouse } from '@/lib/packing/queue'
import BenchView, { type ScanHandler } from './BenchView'
import DispatchView from './DispatchView'
import HoldsView from './HoldsView'
import PackagingView from './PackagingView'
import PackingOverview from './PackingOverview'
import { PackingSplitSkeleton } from './PackingOverviewSkeleton'
import ScanBar from './ScanBar'
import SettingsView from './SettingsView'
import { classifyScan } from './bench-scan'
import { call } from './packing-api'

// i18n-keys: admin.packing.tabs.*
// Overview leads the tabs, but the bench stays the default so a scanner lands on it.
type View = 'overview' | 'bench' | 'dispatch' | 'hold' | 'packaging' | 'settings'
const VIEWS: View[] = ['overview', 'bench', 'dispatch', 'hold', 'packaging', 'settings']
const KEY = 'packing.warehouse'
// /orders/packing/<order id>/edit reopens that order on the bench.
const EDIT = /\/[^/]+\/edit\/?$/

export default function PackingClient({ orderId = null }: { orderId?: string | null } = {}) {
  const t = useTranslations('admin.packing')
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const sp = useSearchParams()
  const raw = sp.get('view') as View | null
  const view: View = raw && VIEWS.includes(raw) ? raw : 'bench'
  const [warehouses, setWarehouses] = useState<PackWarehouse[]>([])
  const [whId, setWhId] = useState<string | null>(null)
  const [whLoaded, setWhLoaded] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerBtn = useRef<HTMLButtonElement>(null)
  const [openOrderId, setOpenOrderId] = useState<string | null>(orderId)
  const base = pathname.replace(EDIT, '')
  const scanFn = useRef<ScanHandler | null>(null)
  const registerScan = useCallback((fn: ScanHandler | null) => {
    scanFn.current = fn
  }, [])

  useEffect(() => {
    call('/api/admin/packing/warehouses').then(r => {
      const list: PackWarehouse[] = r.data.warehouses ?? []
      setWarehouses(list)
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null
      setWhId(list.find(w => w.id === saved)?.id ?? list.find(w => w.isDefault)?.id ?? list[0]?.id ?? null)
    }).finally(() => setWhLoaded(true))
  }, [])

  const go = useCallback((v: View) => tabReplace(v === 'bench' ? base : `${base}?view=${v}`, { scroll: false }), [tabReplace, base])
  const linkFor = useCallback((id: string) => `${base}/${id}/edit`, [base])
  // The address follows the open order without remounting the page, so a reload or a shared link resumes it.
  const onOrderChange = useCallback(
    (id: string | null) => {
      if (view !== 'bench') return
      const want = id ? linkFor(id) : base
      if (window.location.pathname !== want) window.history.replaceState(null, '', want)
    },
    [view, base, linkFor]
  )
  function chooseWarehouse(id: string) {
    setWhId(id)
    setPickerOpen(false)
    window.localStorage.setItem(KEY, id)
  }

  // The active view handles a scan; elsewhere (holds, packaging, settings) an order code still jumps to the bench.
  const onScan = useCallback(
    async (code: string) => {
      if (scanFn.current) return scanFn.current(code)
      const out = await classifyScan(code)
      if (out.kind === 'order') {
        setOpenOrderId(out.orderId)
        go('bench')
      }
    },
    [go]
  )

  const wh = warehouses.find(w => w.id === whId)
  const actions = (
    <>
      <div className="relative" data-tour="packing.warehouse">
        <button ref={pickerBtn} type="button" onClick={() => setPickerOpen(o => !o)} aria-expanded={pickerOpen} aria-haspopup="listbox" className="inline-flex h-control items-center gap-2 rounded-lg border border-border-default bg-surface px-3 text-sm text-foreground hover:bg-surface-secondary">
          <Warehouse className="h-4 w-4 text-foreground-muted" />
          {wh?.name ?? t('warehouse.none')}
          <ChevronDown className="h-4 w-4 text-foreground-muted" />
        </button>
        <Popover as="ul" open={pickerOpen} anchor={pickerBtn} placement="bottom-end" sameWidth="min" onDismiss={() => setPickerOpen(false)} role="listbox" className="min-w-48 rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
            {warehouses.map(w => (
              <li key={w.id} role="option" aria-selected={w.id === whId}>
                <button type="button" onClick={() => chooseWarehouse(w.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2 max-md:min-h-control text-start text-sm text-foreground hover:bg-surface-secondary">
                  {w.name}
                  <span className="font-mono text-xs text-foreground-muted">{w.code}</span>
                </button>
              </li>
            ))}
        </Popover>
      </div>
      <div className="flex w-full min-w-0 items-center sm:w-80" data-tour="packing.scan">
        <ScanBar onScan={onScan} />
      </div>
    </>
  )
  return (
    <TabActionsHost>
      <div className="h-full flex flex-col">
        <div className="px-4 sm:px-6 pt-4 sm:pt-6 shrink-0 space-y-5 max-md:space-y-4">
          <PageHeader title={t('title')} description={t('description')} actions={actions} />
          <div data-tour="packing.tabs">
            <Tabs tabs={VIEWS.map(id => ({ id, label: t(`tabs.${id}`) }))} value={view} onChange={go} />
          </div>
        </div>
        <ListBusy nav={false} busy={tabPending} className="flex-1 min-h-0 flex flex-col" innerClassName="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6" data-tour="packing.work">
          {view === 'settings' ? (
            <SettingsView />
          ) : view === 'packaging' ? (
            <PackagingView />
          ) : !whId && !whLoaded ? (
            <PackingSplitSkeleton />
          ) : !whId ? (
            <p className="rounded-xl border border-border-default bg-surface-elevated p-8 text-center text-sm text-foreground-muted">{t('warehouse.empty')}</p>
          ) : view === 'overview' ? (
            <PackingOverview warehouseId={whId} onOpen={go} />
          ) : view === 'bench' ? (
            <BenchView warehouseId={whId} registerScan={registerScan} openOrderId={openOrderId} onOpened={() => setOpenOrderId(null)} onOrderChange={onOrderChange} linkFor={linkFor} />
          ) : view === 'dispatch' ? (
            <DispatchView warehouseId={whId} registerScan={registerScan} />
          ) : (
            <HoldsView warehouseId={whId} warehouses={warehouses} />
          )}
        </div>
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
