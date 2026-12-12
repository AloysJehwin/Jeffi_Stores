'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ChevronDown, Settings, Warehouse } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import type { PackWarehouse } from '@/lib/packing/queue'
import BenchView, { type ScanHandler } from './BenchView'
import DispatchView from './DispatchView'
import HoldsView from './HoldsView'
import ScanBar from './ScanBar'
import SettingsView from './SettingsView'
import { classifyScan } from './bench-scan'
import { call } from './packing-api'

type View = 'bench' | 'dispatch' | 'hold' | 'settings'
const VIEWS: View[] = ['bench', 'dispatch', 'hold', 'settings']
const KEY = 'packing.warehouse'

export default function PackingClient() {
  const t = useTranslations('admin.packing')
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const raw = sp.get('view') as View | null
  const view: View = raw && VIEWS.includes(raw) ? raw : 'bench'
  const [warehouses, setWarehouses] = useState<PackWarehouse[]>([])
  const [whId, setWhId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [openOrderId, setOpenOrderId] = useState<string | null>(null)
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
    })
  }, [])

  const go = useCallback((v: View) => router.replace(v === 'bench' ? pathname : `${pathname}?view=${v}`, { scroll: false }), [router, pathname])
  function chooseWarehouse(id: string) {
    setWhId(id)
    setPickerOpen(false)
    window.localStorage.setItem(KEY, id)
  }

  // The active view handles a scan; elsewhere (holds, settings) an order code still jumps to the bench.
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
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-foreground">{t('title')}</h1>
        </div>
        <div className="relative">
          <button type="button" onClick={() => setPickerOpen(o => !o)} aria-expanded={pickerOpen} aria-haspopup="listbox" className="inline-flex h-control items-center gap-2 rounded-lg border border-border-default bg-surface px-3 text-sm text-foreground hover:bg-surface-secondary">
            <Warehouse className="h-4 w-4 text-foreground-muted" />
            {wh?.name ?? t('warehouse.none')}
            <ChevronDown className="h-4 w-4 text-foreground-muted" />
          </button>
          {pickerOpen && (
            <ul role="listbox" className="absolute left-0 z-20 mt-1 min-w-48 rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
              {warehouses.map(w => (
                <li key={w.id} role="option" aria-selected={w.id === whId}>
                  <button type="button" onClick={() => chooseWarehouse(w.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm text-foreground hover:bg-surface-secondary">
                    {w.name}
                    <span className="font-mono text-xs text-foreground-muted">{w.code}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex min-w-64 flex-1 items-center">
          <ScanBar onScan={onScan} />
        </div>
      </div>

      <TabActionsHost>
        <Tabs
          tabs={[
            { id: 'bench', label: t('tabs.bench') },
            { id: 'dispatch', label: t('tabs.dispatch') },
            { id: 'hold', label: t('tabs.hold') },
          ]}
          value={(view === 'settings' ? '' : view) as 'bench'}
          onChange={go}
          actions={
            <button type="button" onClick={() => go('settings')} aria-label={t('settings.open')} title={t('settings.open')} aria-pressed={view === 'settings'} className={`inline-flex h-control aspect-square items-center justify-center rounded-lg border border-border-default text-foreground hover:bg-surface-secondary ${view === 'settings' ? 'bg-surface-secondary' : ''}`}>
              <Settings className="h-4 w-4" />
            </button>
          }
        />
        <div className="mt-4">
          {view === 'settings' ? (
            <SettingsView />
          ) : !whId ? (
            <p className="rounded-xl border border-border-default bg-surface-elevated p-8 text-center text-sm text-foreground-muted">{t('warehouse.empty')}</p>
          ) : view === 'bench' ? (
            <BenchView warehouseId={whId} registerScan={registerScan} openOrderId={openOrderId} onOpened={() => setOpenOrderId(null)} />
          ) : view === 'dispatch' ? (
            <DispatchView warehouseId={whId} registerScan={registerScan} />
          ) : (
            <HoldsView warehouseId={whId} warehouses={warehouses} />
          )}
        </div>
      </TabActionsHost>
    </div>
  )
}
