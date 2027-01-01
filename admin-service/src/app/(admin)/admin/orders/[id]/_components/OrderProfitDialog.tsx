'use client'

import { Fragment, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { unitSymbol } from '@jeffi/api-contracts'
import { Dialog } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useUnitWords } from '@/hooks/useUnitWords'
import { normUnit } from '@/lib/catalog/selling-unit'
import { getUnitDef } from '@/lib/catalog/units'
import type { CostPart, OrderProfit, ProfitLine, SupplierOption } from '@/lib/orders/profit'

const SERIALS_SHOWN = 6
const MEASURED = ['length', 'area', 'volume', 'weight'] as const
export const LINK = 'text-accent-600 hover:underline'
export const LOSS = 'text-red-600 dark:text-red-400'

/** Money, share and count as this order's rows write them. */
export function useFigures(currency: string) {
  const f = useStoreFormatters()
  const money = (n: number) => f.money(n, { currency })
  const each = (n: number, of = currency) => f.money(n, Math.abs(n * 100 - Math.round(n * 100)) > 0.001 ? { currency: of, fractionDigits: 4 } : { currency: of })
  return {
    money,
    /** A price per piece, with four decimals where two would round it (a screw at ₹0.4725). */
    each,
    /** A total shared out per piece: four decimals only under one rupee. */
    share: (n: number) => (Math.abs(n) < 1 ? each(Math.round(n * 10000) / 10000) : money(n)),
    margin: (n: number | null) => (n == null ? '–' : f.percent(n, 1)),
    count: (n: number) => f.number(n),
  }
}
type Show = ReturnType<typeof useFigures>

/** Label and figure on one line; the label wraps, the figure never does. */
export function Row({ label, value, strong, loss }: { label: ReactNode; value: ReactNode; strong?: boolean; loss?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={`min-w-0 [overflow-wrap:anywhere] ${strong ? 'font-medium text-foreground' : 'text-foreground-secondary'}`}>{label}</dt>
      <dd className={`shrink-0 text-end tabular-nums ${strong ? 'font-semibold' : ''} ${loss ? LOSS : 'text-foreground'}`}>{value}</dd>
    </div>
  )
}

/** "4 packs", "2 kg", and what the prices beside it are for: "Per piece", "Per metre". */
function useSold(line: ProfitLine) {
  const t = useTranslations('admin.commerce')
  const words = useUnitWords()
  const show = useStoreFormatters()
  const unit = line.unit || 'pcs'
  const dimension = MEASURED.find(d => getUnitDef(d, normUnit(unit)) || getUnitDef(d, unit))
  const row = { unit, dimension, factor: 1 }
  const packed = line.pieces !== line.quantity
  const amount = unitSymbol(unit) === unit ? words.amount(line.quantity, row) : `${show.number(line.quantity)} ${unitSymbol(unit)}`
  return {
    amount: packed ? `${amount} (${words.amount(line.pieces, { unit: 'pcs', factor: 1 })})` : amount,
    per: t('unitWords.per', { unit: packed ? t('unitWords.piece') : words.one(row) }),
  }
}

/** Pieces that share a cost: what one cost, who it was bought from, on which receipt. */
function Part({ part, show, alone }: { part: CostPart; show: Show; alone: boolean }) {
  const t = useTranslations('admin.commerce')
  const { receipt, supplier, serials } = part
  const traced = !!(receipt || part.batch || serials.length)
  const bought = traced && supplier
  const source = part.from === 'price'
    ? t('orders.profit.buyingPrice')
    : part.from === 'own' ? t('productSuppliers.madeByUs') : part.from === 'supplier'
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
        {!(alone && part.from === 'own') && <span className="shrink-0 tabular-nums text-foreground"><Ltr>{part.unitCost ? `${show.count(part.pieces)} × ${show.each(part.unitCost)}` : show.count(part.pieces)}</Ltr></span>}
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
          {option.listPrice != null && <> · {t('productSuppliers.listLess', { price: show.each(option.listPrice, option.currency), discount: show.count(option.discountPct ?? 0) })}</>}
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

/** One product: from its price on the order to what it earned, for one piece and for all of them. */
function Product({ line, show, canEdit }: { line: ProfitLine; show: Show; canEdit: boolean }) {
  const t = useTranslations('admin.commerce')
  const { amount, per } = useSold(line)
  const open = line.pieces - line.parts.reduce((n, p) => n + (p.from === 'receipt' ? p.pieces : 0), 0)
  const single = line.pieces === 1 || !(line.pieces > 0)
  const known = line.cost != null && line.profit != null
  const loss = (line.profit ?? 0) < 0
  const rows: { label: string; total: number; strong?: boolean; loss?: boolean }[] = [
    ...(line.sales > 0 && (line.discount > 0 || line.tax > 0) ? [{ label: t('orders.profit.charged'), total: line.charged }] : []),
    ...(line.sales > 0 && line.discount > 0 ? [{ label: t('orders.profit.discount'), total: -line.discount }] : []),
    ...(line.sales > 0 && line.tax > 0 ? [{ label: t('orders.profit.taxInPrice'), total: -line.tax }] : []),
    { label: t('orders.profit.soldForNoTax'), total: line.sales },
    // 0 - x, not -x: a cost of nothing has no minus sign.
    ...(known ? [{ label: t('orders.profit.cost'), total: 0 - line.cost! }, { label: t('orders.profit.title'), total: line.profit!, strong: true, loss }] : []),
  ]
  return (
    <li className="space-y-3 rounded-lg border border-border-default p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-foreground [overflow-wrap:anywhere]"><bdi>{line.name}</bdi></p>
          <p className="text-foreground-muted">{amount}</p>
        </div>
        {known && (
          <div className="shrink-0 text-end tabular-nums">
            <p className={`text-base font-semibold ${loss ? LOSS : 'text-foreground'}`}>{show.money(line.profit!)}</p>
            <p className="text-foreground-muted">{t('orders.profit.margin')} {show.margin(line.margin)}</p>
          </div>
        )}
      </div>
      <table className="w-full tabular-nums">
        <thead>
          <tr className="text-foreground-muted">
            <td className="p-0" />
            {!single && <th scope="col" className="w-20 whitespace-nowrap pb-1 pe-0 ps-3 text-end font-normal sm:w-36">{per}</th>}
            <th scope="col" className="w-24 pb-1 pe-0 ps-3 text-end font-normal sm:w-36">{t('orders.profit.total')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.label} className={`border-t border-border-default ${r.strong ? 'font-semibold' : ''} ${r.loss ? LOSS : 'text-foreground'}`}>
              <th scope="row" className={`px-0 py-1.5 text-start align-baseline ${r.strong ? 'font-semibold text-foreground' : 'font-normal text-foreground-secondary'}`}>{r.label}</th>
              {!single && <td className="whitespace-nowrap py-1.5 pe-0 ps-3 text-end align-baseline"><Ltr>{show.share(r.total / line.pieces)}</Ltr></td>}
              <td className="whitespace-nowrap py-1.5 pe-0 ps-3 text-end align-baseline"><Ltr>{show.money(r.total)}</Ltr></td>
            </tr>
          ))}
        </tbody>
      </table>
      {line.parts.some(p => p.from || p.receipt || p.batch || p.serials.length > 0) && <ul className="space-y-1.5">{line.parts.map((p, i) => <Part key={i} part={p} show={show} alone={line.parts.length === 1} />)}</ul>}
      {line.cost == null && (
        <p className="text-foreground-muted">
          {t('orders.profit.noBuyingPrice')}
          {canEdit && line.productId && <> <Link href={`/admin/products/${line.productId}/view`} className={LINK}>{t('orders.profit.addPrice')}</Link></>}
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

/** How the products add up to the order's own profit. */
function WholeOrder({ profit: p, show }: { profit: OrderProfit; show: Show }) {
  const t = useTranslations('admin.commerce')
  const total = p.totals
  if (!total) return null
  const goods = p.lines.reduce((n, l) => n + (l.cost == null ? 0 : l.sales), 0)
  return (
    <section className="space-y-2 rounded-lg bg-surface-secondary p-3 sm:p-4">
      <h3 className="font-medium text-foreground">{t('orders.profit.wholeOrder')}</h3>
      <dl className="space-y-1.5">
        {(p.delivery > 0 || p.refunded > 0) && <Row label={t('orders.profit.goods')} value={show.money(goods)} />}
        {p.delivery > 0 && <Row label={t('orders.profit.delivery')} value={show.money(p.delivery)} />}
        {p.refunded > 0 && <Row label={t('orders.profit.refunded')} value={show.money(-p.refunded)} />}
        <Row label={t('orders.profit.soldForNoTax')} value={show.money(total.sales)} />
        <Row label={t('orders.profit.cost')} value={show.money(0 - (total.cost + p.costBack))} />
        {p.costBack > 0 && <Row label={t('orders.profit.costBack')} value={show.money(p.costBack)} />}
        <Row label={p.state === 'expected' ? t('orders.profit.expected') : t('orders.profit.title')} value={show.money(total.profit)} strong loss={total.profit < 0} />
        <Row label={t('orders.profit.margin')} value={show.margin(total.margin)} />
        {!!p.courierBill && (
          <>
            <Row label={t('orders.profit.courierBill')} value={show.money(-p.courierBill)} />
            <Row label={t('orders.profit.afterCourier')} value={show.money(total.profit - p.courierBill)} strong loss={total.profit < p.courierBill} />
          </>
        )}
      </dl>
      {p.costedLines < p.lineCount && <p className="text-foreground-muted">{t('orders.profit.counted', { known: show.count(p.costedLines), total: show.count(p.lineCount) })}</p>}
      <p className="text-foreground-muted">{t('orders.profit.notCounted')}</p>
    </section>
  )
}

/** What every product of the order earned, and how that makes the order's profit. */
export default function OrderProfitDialog({ profit, canEditProducts, open, onClose }: { profit: OrderProfit; canEditProducts: boolean; open: boolean; onClose: () => void }) {
  const t = useTranslations('admin.commerce')
  const show = useFigures(profit.currency)
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={t('orders.profit.perProduct')}>
      <div className="space-y-4 text-sm">
        <ul className="space-y-3">{profit.lines.map(l => <Product key={l.id} line={l} show={show} canEdit={canEditProducts} />)}</ul>
        <WholeOrder profit={profit} show={show} />
      </div>
    </Dialog>
  )
}
