'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { RefreshCw, Upload } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { Badge, Banner, Kpi, Section, api, btnGhost, count, inputCls, money, when, type Col } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { InventoryRow, InventoryView } from '@/lib/marketplace/stock'
import AjioStockFile from './AjioStockFile'
import { InventoryLoading } from './skeletons'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { CHANNEL_LABEL, type MarketplaceChannel } from '@/lib/marketplace/types'
import { consoleApiBase } from '@/lib/marketplace/channels'

type Channel = MarketplaceChannel
const LABEL: Record<Channel, string> = CHANNEL_LABEL

const drifted = (r: InventoryRow) => r.ourPrice != null && r.listedPrice != null && Math.abs(r.ourPrice - r.listedPrice) >= 0.01

type T = ReturnType<typeof useTranslations>

// Stored run statuses and counters; one we do not know is shown as stored.
// i18n-keys: admin.marketing.marketplace.inventory.runStatus.*
// i18n-keys: admin.marketing.marketplace.inventory.runCount.*
const runStatus = (t: T, status: string) => (t.has(`marketplace.inventory.runStatus.${status}`) ? t(`marketplace.inventory.runStatus.${status}`) : status)
const runCount = (t: T, name: string, value: number) =>
  t.has(`marketplace.inventory.runCount.${name}`) ? t(`marketplace.inventory.runCount.${name}`, { count: value }) : `${name} ${value}`

const columns = (t: T): Col<InventoryRow>[] => [
  {
    key: 'sku',
    label: t('marketplace.inventory.cols.listing'),
    render: r => (
      <div className="min-w-0 max-w-[18rem]">
        <p className="truncate text-sm text-foreground">{r.title}</p>
        <p className="truncate font-mono text-xs text-foreground-muted">{r.sku}</p>
      </div>
    ),
    sort: r => r.title,
  },
  { key: 'stock', label: t('marketplace.inventory.cols.ourStock'), num: true, render: r => (r.available == null ? '-' : count(r.available)), sort: r => r.available ?? -1 },
  { key: 'reserved', label: t('marketplace.inventory.cols.reserved'), num: true, render: r => (r.reserved ? count(r.reserved) : '-'), sort: r => r.reserved },
  {
    key: 'push',
    label: t('marketplace.inventory.cols.pushed'),
    num: true,
    render: r =>
      r.pushedQty === r.desired ? (
        count(r.desired)
      ) : (
        <span>
          {r.pushedQty == null ? '-' : count(r.pushedQty)} <span aria-hidden className="inline-block rtl:-scale-x-100">→</span> <span className="font-medium text-amber-600">{count(r.desired)}</span>
        </span>
      ),
    sort: r => r.desired - (r.pushedQty ?? 0),
  },
  {
    key: 'at',
    label: t('marketplace.inventory.cols.lastPush'),
    render: r =>
      r.pushError ? (
        <span title={r.pushError}>
          <Badge tone="red">{t('marketplace.inventory.failed')}</Badge>
        </span>
      ) : r.pushedAt ? (
        when(r.pushedAt)
      ) : (
        <span className="text-foreground-muted">{t('marketplace.inventory.never')}</span>
      ),
    sort: r => (r.pushError ? '0' : r.pushedAt ?? ''),
  },
  {
    key: 'price',
    label: t('marketplace.inventory.cols.price'),
    num: true,
    render: r =>
      drifted(r) ? (
        <span title={t('marketplace.inventory.priceDrift', { listed: money(r.listedPrice!), ours: money(r.ourPrice!) })}>
          {money(r.ourPrice!)} <Badge tone="amber">{money(r.listedPrice!)}</Badge>
        </span>
      ) : r.ourPrice == null ? (
        '-'
      ) : (
        money(r.ourPrice)
      ),
    sort: r => r.ourPrice ?? -1,
  },
]

// Without a stock API there is no push to report, only the number the file gets.
const toUpload = (t: T): Col<InventoryRow> => ({ key: 'file', label: t('marketplace.inventory.cols.toUpload'), num: true, render: r => count(r.desired), sort: r => r.desired })
const fileColumns = (t: T) => columns(t).filter(c => c.key !== 'at').map(c => (c.key === 'push' ? toUpload(t) : c))

/** Stock on the marketplace: your stock less open orders and the safety buffer, per mapped listing.
 * `byFile`: the channel takes it as an uploaded file, not a push. */
export default function InventoryPanel({ channel, byFile = false }: { channel: Channel; byFile?: boolean }) {
  const name = LABEL[channel]
  const base = `${consoleApiBase(channel)}/stock`
  const canWrite = useCanWrite(channel)
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const [data, setData] = useState<InventoryView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [buffer, setBuffer] = useState('')
  const [busy, setBusy] = useState<'push' | 'buffer' | 'load' | null>(null)

  const load = useCallback(async () => {
    setBusy(b => b ?? 'load')
    const r = await api<InventoryView>(base)
    setBusy(b => (b === 'load' ? null : b))
    if (!r.ok) return setError(r.data.error || t('marketplace.inventory.loadFailed'))
    setError(null)
    setData(r.data)
    setBuffer(String(r.data.buffer))
  }, [base, t])
  useEffect(() => {
    load()
  }, [load])

  async function push() {
    setBusy('push')
    const r = await api(base, { method: 'POST' })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.inventory.pushFailed'))
    const c = r.data?.counts ?? {}
    const failed = Number(c.failed ?? 0)
    const changed = count(Number(c.changed ?? 0))
    const text = failed ? t('marketplace.inventory.pushedPartial', { changed, failed: count(failed) }) : t('marketplace.inventory.pushedDone', { changed })
    toast.result({ ok: r.data?.status !== 'error', text, error: r.data?.errors?.[0]?.message }, { warning: failed > 0 })
    load()
  }

  async function saveBuffer() {
    const n = Number(buffer)
    if (!Number.isInteger(n) || n < 0 || n > 1000) return toast.error(t('marketplace.inventory.bufferRange'))
    setBusy('buffer')
    const r = await api(base, { method: 'PUT', json: { buffer: n } })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.couldNotSave'))
    toast.success(byFile ? t('marketplace.inventory.bufferSetFile', { channel: name, buffer: n }) : t('marketplace.inventory.bufferSetPush', { channel: name, buffer: n }))
    load()
  }

  if (error && !data) return <Banner ok={false}>{error}</Banner>
  if (!data) return <InventoryLoading />
  const totals = data.totals
  const run = data.lastRun
  // Stock validation is off: the numbers are the channel's own, so nothing is held back from our stock.
  const own = data.mode === 'own'
  const lastRun = run && (
    <p className="mt-3 text-xs text-foreground-muted">
      {t('marketplace.inventory.lastRun', { time: when(run.started_at), status: runStatus(t, run.status) })}
      {Object.entries(run.counts ?? {})
        .filter(([, v]) => v)
        .map(([k, v]) => ` · ${runCount(t, k, v)}`)
        .join('')}
      {run.errors?.[0] ? ` · ${run.errors[0].message}` : ''}
    </p>
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      {error && <Banner ok={false}>{error}</Banner>}
      <WidgetArea area={`marketplace.${channel}.inventory.kpis`}>
        <Kpi
          label={t('marketplace.inventory.kpi.withStock')}
          value={count(totals.rows)}
          sub={
            byFile
              ? t('marketplace.inventory.kpi.mapped')
              : data.warehouse
                ? t('marketplace.inventory.kpi.warehouse', { warehouse: data.warehouse })
                : t('marketplace.inventory.kpi.noWarehouse')
          }
          highlight
        />
        {!byFile && (
          <Kpi
            label={t('marketplace.inventory.kpi.waiting')}
            value={count(totals.pending)}
            sub={data.lastPushAt ? t('marketplace.inventory.kpi.lastPushed', { time: when(data.lastPushAt) }) : t('marketplace.inventory.kpi.notPushed')}
          />
        )}
        {!byFile && <Kpi label={t('marketplace.inventory.kpi.pushErrors')} value={count(totals.errors)} />}
        <Kpi label={t('marketplace.inventory.kpi.priceDiffers')} value={count(totals.drift)} sub={t('marketplace.inventory.kpi.priceDiffersSub')} />
      </WidgetArea>

      {byFile && <AjioStockFile />}

      <Section
        title={t('marketplace.inventory.title')}
        action={
          <div className="flex items-center gap-1">
            <ExportButton exportKey={`${channel}.stock`} />
            <IconButton icon={RefreshCw} label={t('marketplace.common.refresh')} busy={busy === 'load'} onClick={load} />
            {canWrite && !byFile && <IconButton icon={Upload} label={t('marketplace.inventory.pushNow')} variant="accent" busy={busy === 'push'} disabled={!totals.rows} onClick={push} />}
          </div>
        }
      >
        <p className="mb-3 text-xs text-foreground-muted">
          {own ? t('channelProducts.stock.mode.ownInProducts', { channel: name }) : byFile ? t('marketplace.inventory.howFile') : t('marketplace.inventory.howPush', { channel: name })}
        </p>
        {!byFile && !data.warehouse && <Banner ok={false}>{t('marketplace.inventory.addWarehouse', { channel: name })}</Banner>}
        <div className="mt-3">
          <Table rows={data.rows} cols={(byFile ? fileColumns(t) : columns(t)).filter(c => !own || (c.key !== 'stock' && c.key !== 'reserved'))} rowKey={r => r.sku} empty={t('marketplace.inventory.empty', { channel: name })} />
        </div>
        {own && lastRun}
      </Section>

      {!own && (
        <Section title={t('marketplace.inventory.bufferTitle')}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block sm:w-40">
              <span className="mb-1 block text-xs font-medium text-foreground-secondary">{t('marketplace.inventory.unitsHeld')}</span>
              <input type="number" min={0} max={1000} value={buffer} disabled={!canWrite} onChange={e => setBuffer(e.target.value)} className={inputCls} />
            </label>
            {canWrite && (
              <button type="button" className={btnGhost} disabled={busy === 'buffer' || buffer === String(data.buffer)} onClick={saveBuffer}>
                {busy === 'buffer' ? t('marketplace.common.saving') : t('marketplace.inventory.saveBuffer')}
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-foreground-muted">{t('marketplace.inventory.bufferHint')}</p>
          {lastRun}
        </Section>
      )}
    </div>
  )
}
