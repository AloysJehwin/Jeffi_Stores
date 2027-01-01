'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { OrderProfit } from '@/lib/orders/profit'
import OrderProfitDialog, { LINK, LOSS, Row, useFigures } from './OrderProfitDialog'

interface Loaded {
  profit: OrderProfit
  canEditProducts: boolean
}

function Figures({ data: { profit: p, canEditProducts } }: { data: Loaded }) {
  const t = useTranslations('admin.commerce')
  const show = useFigures(p.currency)
  const [open, setOpen] = useState(false)
  const courier = p.courierBill ? <Row label={t('orders.profit.courierBill')} value={show.money(p.courierBill)} /> : null

  if (p.state === 'cancelled' || p.state === 'returned')
    return (
      <div className="space-y-2 text-sm">
        <p className="text-foreground-secondary">{p.state === 'cancelled' ? t('orders.profit.cancelled') : t('orders.profit.returned')}</p>
        {courier && <dl>{courier}</dl>}
      </div>
    )

  const total = p.totals
  const note = p.state === 'refunded' ? t('orders.profit.refundedAll') : p.state === 'replacement' ? t('orders.profit.replacement') : null
  const source = p.estimate
    ? p.basis === 'supplier' ? t('orders.profit.source.supplier') : t('orders.profit.source.partEstimate')
    : p.basis === 'receipt' ? t('orders.profit.source.receipt') : p.basis === 'price' ? t('orders.profit.source.price') : p.basis === 'own' ? t('orders.profit.source.own') : t('orders.profit.source.mixed')
  return (
    <div className="space-y-3 text-sm">
      {total ? (
        <>
          <dl className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className="min-w-0 font-medium text-foreground">{p.state === 'expected' ? t('orders.profit.expected') : t('orders.profit.title')}</dt>
              <dd className={`text-end text-xl font-semibold tabular-nums ${total.profit < 0 ? LOSS : 'text-foreground'}`}>{show.money(total.profit)}</dd>
            </div>
            <Row label={t('orders.profit.margin')} value={show.margin(total.margin)} />
            <Row label={t('orders.profit.soldForNoTax')} value={show.money(total.sales)} />
            <Row label={t('orders.profit.cost')} value={show.money(total.cost)} />
          </dl>
          <div className="space-y-1 text-xs text-foreground-muted">
            {note && <p>{note}</p>}
            <p>{source}</p>
            {p.costedLines < p.lineCount && <p>{t('orders.profit.counted', { known: show.count(p.costedLines), total: show.count(p.lineCount) })}</p>}
          </div>
        </>
      ) : (
        <p className="text-foreground-secondary">{t('orders.profit.noBuyingPrice')}</p>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="control-md w-full justify-center border border-border-default text-sm font-medium text-accent-500 hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        {t('orders.profit.showDetails')}
      </button>
      <OrderProfitDialog profit={p} canEditProducts={canEditProducts} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

/** What this order earned. For staff who may see money: the page leaves it out for the rest, and so does a refusal. */
export default function OrderProfitCard({ orderId, version }: { orderId: string; version?: string | null }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('admin.core')
  const [data, setData] = useState<Loaded | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'hidden'>('loading')
  const [turn, setTurn] = useState(0)
  const again = useCallback(() => setTurn(n => n + 1), [])
  useLiveRefresh(again)

  useEffect(() => {
    let live = true
    fetch(`/api/admin/orders/${orderId}/profit`)
      .then(async r => {
        if (!live) return
        if (r.status === 401 || r.status === 403) return setState('hidden')
        if (!r.ok) throw new Error(String(r.status))
        const next = (await r.json()) as Loaded
        if (!live) return
        setData(next)
        setState('ready')
      })
      // A failed refresh keeps the figures that are there.
      .catch(() => live && setState(s => (s === 'ready' ? s : 'failed')))
    return () => {
      live = false
    }
  }, [orderId, version, turn])

  if (state === 'hidden') return null
  return (
    <Card title={t('orders.profit.title')}>
      {data ? (
        <Figures data={data} />
      ) : state === 'failed' ? (
        <p className="text-xs text-foreground-muted">
          {t('orders.profit.loadFailed')}{' '}
          <button type="button" onClick={() => { setState('loading'); again() }} className={LINK}>
            {tc('changeLog.retry')}
          </button>
        </p>
      ) : (
        <div className="h-44"><LoadingLines lines={6} /></div>
      )}
    </Card>
  )
}
