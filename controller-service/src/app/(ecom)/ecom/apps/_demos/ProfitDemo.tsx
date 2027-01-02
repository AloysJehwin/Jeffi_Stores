'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Banknote, PackageCheck, Store } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { CARD, Chip, Film, Meter, Num, Rise, Row, useFilm } from './motion-b'

// What one sale leaves the shop: price, less GST, commission, shipping and cost price.
const PRICE = 2499
const GST = 381
const SHIPPING = 70
const COST = 1200
const left = (commission: number) => PRICE - GST - commission - SHIPPING - COST
const SOLD = [
  { name: 'Nova Shop', commission: 0 },
  { name: 'JioMart', commission: 200 },
  { name: 'Flipkart', commission: 250 },
  { name: 'Amazon', commission: 275 },
]

export default function ProfitDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'order', label: t('apps.words.order'), icon: PackageCheck },
    { id: 'channels', label: t('apps.words.channels'), icon: Store },
    { id: 'payouts', label: t('apps.demos.marketplaces.stepPayouts'), icon: Banknote },
  ]
  const film = useFilm(STEPS, [5, 4, 3])
  const b = film.beat
  const takes = [
    { label: t('tools.margin.gstIncluded'), value: GST },
    { label: t('tools.margin.commissionOut'), value: 275 },
    { label: t('tools.margin.shippingOut'), value: SHIPPING },
    { label: t('tools.margin.costOut'), value: COST },
  ]
  return (
    <Film film={film} caption={t('apps.demos.marketplaces.caption')}>
      {film.step === 'order' && (
        <>
          <p className="break-words text-sm font-semibold">{t('apps.demos.marketplaces.orderLine', { channel: 'Amazon', id: 'OD-1043' })}</p>
          <div className={clsx(CARD, 'space-y-2')}>
            <Row label={t('apps.words.price')} value={rs(PRICE)} />
            {takes.map((x, i) => <Rise key={x.label} show={b >= i + 1} y={6}><Row label={x.label} value={`-${rs(x.value)}`} /></Rise>)}
          </div>
          <Rise show={b >= 5} className="org-glow min-w-0 rounded-2xl px-4 py-3">
            <p className="text-sm text-foreground-secondary">{t('tools.margin.profit')}</p>
            <p className="font-display text-3xl font-medium tabular-nums"><Num on={b >= 5} value={left(275)} /></p>
          </Rise>
        </>
      )}

      {film.step === 'channels' && (
        <>
          <p className="break-words text-sm font-semibold">{t('apps.demos.marketplaces.product', { name: 'Wireless Headphones', sku: 'NS-AUD-01' })}</p>
          <p className="text-xs text-foreground-muted">{t('tools.margin.profit')}</p>
          <div className={clsx(CARD, 'space-y-4 py-4')}>
            {SOLD.map((c, i) => <Meter key={c.name} label={c.name} value={rs(left(c.commission))} pct={Math.round((left(c.commission) / left(0)) * 100)} on={b >= i + 1} gold={i === 0} />)}
          </div>
        </>
      )}

      {film.step === 'payouts' && (
        <>
          <div className={clsx(CARD, 'space-y-1.5')}>
            <Row label={t('apps.demos.marketplaces.sales')} value={rs(48200)} />
            <Rise show={b >= 1}><Row label={t('apps.demos.marketplaces.charges')} value={`-${rs(6980)}`} /></Rise>
            <Rise show={b >= 2}><Row label={t('apps.demos.marketplaces.tax')} value={`-${rs(1100)}`} /></Rise>
            <Rise show={b >= 3}><Row label={t('apps.demos.marketplaces.toBank')} value={<Num on={b >= 3} value={40120} />} strong /></Rise>
          </div>
          <Rise show={b >= 3} y={6}><Chip tone="ok">{t('apps.demos.marketplaces.matched', { matched: 18, lines: 18 })}</Chip></Rise>
        </>
      )}
    </Film>
  )
}
