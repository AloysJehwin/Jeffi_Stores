'use client'

import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { unitSymbol } from '@jeffi/api-contracts'
import { Card } from '@/components/admin/kit'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { badgeCls } from '@/components/admin/kit/tones'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { CostPart, OrderProfit, ProfitLine, SupplierOption } from '@/lib/orders/profit'

interface Loaded {
  profit: OrderProfit
  canEditProducts: boolean
}

const SERIALS_SHOWN = 6
const LINK = 'text-accent-600 hover:underline'
const LOSS = 'text-red-600 dark:text-red-400'

/** Money, share and count as this order's rows write them. */
function useFigures(currency: string) {
  const f = useStoreFormatters()
  return {
    money: (n: number) => f.money(n, { currency }),
    /** A price per piece, with four decimals where two would round it (a screw at ₹0.4725). */
    each: (n: number, of = currency) => f.money(n, Math.abs(n * 100 - Math.round(n * 100)) > 0.001 ? { currency: of, fractionDigits: 4 } : { currency: of }),
    margin: (n: number | null) => (n == null ? '–' : f.percent(n, 1)),
    count: (n: number) => f.number(n),
  }
}
type Show = ReturnType<typeof useFigures>

/** Label and figure on one line; the label wraps, the figure never does. */
function Row({ label, value, strong, loss }: { label: ReactNode; value: ReactNode; strong?: boolean; loss?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={`min-w-0 [overflow-wrap:anywhere] ${strong ? 'font-medium text-foreground' : 'text-foreground-secondary'}`}>{label}</dt>
      <dd className={`shrink-0 text-end tabular-nums ${strong ? 'font-semibold' : ''} ${loss ? LOSS : 'text-foreground'}`}>{value}</dd>
    </div>
  )
}

/** Pieces that share a cost: what one cost, who it was bought from, on which receipt. */
function Part({ part, show }: { part: CostPart; show: Show }) {
  const t = useTranslations('admin.commerce')
  const { receipt, supplier, serials } = part
  const traced = !!(receipt || part.batch || serials.length)
  const bought = traced && supplier
  const source = part.from === 'price'
    ? t('orders.profit.buyingPrice')
    : part.from === 'supplier'
      ? supplier && !bought ? t('orders.profit.estimateAt', { name: supplier.name }) : t('orders.profit.estimate')
      : part.from === 'receipt' ? t('orders.profit.fromReceipt') : t('orders.profit.noPrice')
  const number = receipt && t('orders.profit.receipt', { number: receipt.poNumber ? `${receipt.number} / ${receipt.poNumber}` : receipt.number })
  const more = serials.length > SERIALS_SHOWN ? ` +${serials.length - SERIALS_SHOWN}` : ''
  const facts: ReactNode[] = [
    bought && part.from !== 'receipt' ? source : null,
    number && (receipt?.poId ? <Link href={`/admin/purchase-orders?tab=orders&po=${receipt.poId}`} className="hover:underline">{number}</Link> : number),
    part.batch ? t('orders.profit.batch', { number: part.batch }) : null,
    serials.length ? t('orders.profit.serials', { list: serials.slice(0, SERIALS_SHOWN).join(', ') + more }) : null,
  ].filter(Boolean)
  return (
    <li className="space-y-0.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-foreground-secondary [overflow-wrap:anywhere]">
          {bought ? <>{t('orders.profit.boughtFrom')} <Link href={`/admin/suppliers/${bought.id}/view`} className={LINK}><bdi>{bought.name}</bdi></Link></> : source}
        </span>
        <span className="shrink-0 tabular-nums text-foreground"><Ltr>{part.unitCost ? `${show.count(part.pieces)} × ${show.each(part.unitCost)}` : show.count(part.pieces)}</Ltr></span>
      </div>
      {facts.length > 0 && (
        <p className="text-foreground-muted [overflow-wrap:anywhere]">
          {facts.map((fact, i) => <Fragment key={i}>{i > 0 && ' · '}{fact}</Fragment>)}
        </p>
      )}
    </li>
  )
}

/** One supplier the pieces could have come from, and what the line would earn with it. */
function Supplier({ option, pieces, show }: { option: SupplierOption; pieces: number; show: Show }) {
  const t = useTranslations('admin.commerce')
  return (
    <li className="flex items-baseline justify-between gap-3">
      <div className="min-w-0">
        <Link href={`/admin/suppliers/${option.id}/view`} className={`[overflow-wrap:anywhere] ${LINK}`}><bdi>{option.name}</bdi></Link>
        {option.best && <span className={`ms-1 ${badgeCls('green')}`}>{t('products.view.suppliers.best')}</span>}
        {option.preferred && <span className={`ms-1 ${badgeCls('blue')}`}>{t('products.view.suppliers.preferred')}</span>}
        <p className="text-foreground-muted">
          {option.unitCost == null ? t('orders.profit.noPrice') : <Ltr className="tabular-nums">{`${show.count(pieces)} × ${show.each(option.unitCost, option.currency)}`}</Ltr>}
          {option.otherCurrency && option.unitCost != null && <> · {t('orders.profit.otherCurrency')}</>}
        </p>
      </div>
      {option.profit != null && (
        <div className="shrink-0 text-end tabular-nums">
          <p className={option.profit < 0 ? LOSS : 'text-foreground'}>{show.money(option.profit)}</p>
          <p className="text-foreground-muted">{show.margin(option.margin)}</p>
        </div>
      )}
    </li>
  )
}

function Line({ line, show, canEdit }: { line: ProfitLine; show: Show; canEdit: boolean }) {
  const t = useTranslations('admin.commerce')
  const open = line.pieces - line.parts.reduce((n, p) => n + (p.from === 'receipt' ? p.pieces : 0), 0)
  const sold = `${show.count(line.quantity)}${line.unit ? ` ${unitSymbol(line.unit)}` : ''}`
  return (
    <li className="space-y-1.5 border-t border-border-default pt-3">
      <div>
        <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]"><bdi>{line.name}</bdi></p>
        <p className="text-foreground-muted">{line.pieces === line.quantity ? sold : t('orders.view.qtyPieces', { qty: sold, pieces: show.count(line.pieces) })}</p>
      </div>
      <dl className="space-y-1">
        <Row label={t('orders.profit.soldFor')} value={show.money(line.sales)} />
        {line.cost != null && line.profit != null && (
          <>
            <Row label={t('orders.profit.cost')} value={show.money(line.cost)} />
            <Row label={t('orders.profit.title')} value={show.money(line.profit)} strong loss={line.profit < 0} />
            <Row label={t('orders.profit.margin')} value={show.margin(line.margin)} />
          </>
        )}
      </dl>
      {line.parts.some(p => p.from || p.receipt || p.batch || p.serials.length > 0) && <ul className="space-y-1.5">{line.parts.map((p, i) => <Part key={i} part={p} show={show} />)}</ul>}
      {line.cost == null && (
        <p className="text-foreground-muted">
          {t('orders.profit.noBuyingPrice')}
          {canEdit && line.productId && <> <Link href={`/admin/products/${line.productId}/edit`} className={LINK}>{t('orders.profit.addPrice')}</Link></>}
        </p>
      )}
      {line.suppliers.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-medium text-foreground-secondary">{t('orders.profit.canBuyFrom')}</p>
          <ul className="space-y-1.5">{line.suppliers.map(s => <Supplier key={s.id} option={s} pieces={open} show={show} />)}</ul>
        </div>
      )}
    </li>
  )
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
    : p.basis === 'receipt' ? t('orders.profit.source.receipt') : p.basis === 'price' ? t('orders.profit.source.price') : t('orders.profit.source.mixed')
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
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="control-md w-full justify-center border border-border-default text-sm font-medium text-accent-500 hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        {open ? t('orders.profit.hideDetails') : t('orders.profit.showDetails')}
      </button>
      {open && (
        <div className="space-y-3 text-xs">
          <ul className="space-y-3">{p.lines.map(l => <Line key={l.id} line={l} show={show} canEdit={canEditProducts} />)}</ul>
          {total && (p.delivery > 0 || p.refunded > 0 || p.costBack > 0 || courier) && (
            <dl className="space-y-1 border-t border-border-default pt-3">
              {p.delivery > 0 && <Row label={t('orders.profit.delivery')} value={show.money(p.delivery)} />}
              {p.refunded > 0 && <Row label={t('orders.profit.refunded')} value={show.money(-p.refunded)} />}
              {p.costBack > 0 && <Row label={t('orders.profit.costBack')} value={show.money(-p.costBack)} />}
              {courier}
              {p.courierBill && <Row label={t('orders.profit.afterCourier')} value={show.money(total.profit - p.courierBill)} strong loss={total.profit < p.courierBill} />}
            </dl>
          )}
          <p className="border-t border-border-default pt-3 text-foreground-muted">{t('orders.profit.notCounted')}</p>
        </div>
      )}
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
