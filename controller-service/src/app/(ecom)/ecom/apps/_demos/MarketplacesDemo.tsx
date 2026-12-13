'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { ListChecks, PackageCheck, RefreshCw, Banknote } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { CARD, Chip, Film, Mini, Num, Rise, Row, useFilm } from './motion-b'

export default function MarketplacesDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'listings', label: t('apps.demos.marketplaces.stepListings'), icon: ListChecks },
    { id: 'orders', label: t('apps.words.orders'), icon: PackageCheck },
    { id: 'stock', label: t('apps.demos.marketplaces.stepStock'), icon: RefreshCw },
    { id: 'payouts', label: t('apps.demos.marketplaces.stepPayouts'), icon: Banknote },
  ]
  const film = useFilm(STEPS, [4, 4, 3, 3])
  const b = film.beat
  const channels = [
    { name: 'Amazon', status: t('apps.demos.marketplaces.live'), tone: 'ok' as const },
    { name: 'Flipkart', status: t('apps.demos.marketplaces.submitted'), tone: 'warn' as const },
    { name: 'Myntra', status: t('apps.demos.marketplaces.mapped'), tone: 'neutral' as const },
    { name: 'AJIO', status: t('apps.demos.marketplaces.notMapped'), tone: 'neutral' as const },
  ]
  const buckets = [t('apps.demos.marketplaces.bucketNew'), t('apps.demos.marketplaces.bucketToPack'), t('apps.demos.marketplaces.bucketReady'), t('apps.words.shipped')]
  const active = Math.max(0, Math.min(b - 1, 3))
  return (
    <Film film={film} caption={t('apps.demos.marketplaces.caption')}>
      {film.step === 'listings' && (
        <>
          <p className="break-words text-sm font-semibold">{t('apps.demos.marketplaces.product', { name: 'Wireless Headphones', sku: 'NS-AUD-01' })}</p>
          {channels.map((c, i) => (
            <Rise key={c.name} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{c.name}</span>
              <Chip side tone={c.tone}>{c.status}</Chip>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'orders' && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {buckets.map((label, i) => (
              <span key={label} className={clsx('max-w-full truncate rounded-full px-3 py-1 text-xs font-medium transition-colors duration-500', i === active && b >= 1 ? 'org-burgundy-bg' : 'bg-surface-elevated text-foreground-secondary')}>{label}</span>
            ))}
          </div>
          <Rise show={b >= 1} className={clsx(CARD, 'space-y-1.5')}>
            <p className="break-words text-sm font-semibold">{t('apps.demos.marketplaces.orderLine', { channel: 'Flipkart', id: 'OD-1043' })}</p>
            <p className="text-xs text-foreground-muted">Ananya Iyer · Chennai</p>
            <Chip tone={active === 3 ? 'ok' : 'warn'}>{buckets[active]}</Chip>
          </Rise>
          <Rise show={b >= 2}><p className="text-sm text-foreground-secondary">{t('apps.demos.marketplaces.orderCopy')}</p></Rise>
        </>
      )}

      {film.step === 'stock' && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Mini label={t('apps.demos.marketplaces.ourStock')} value={<Num on={b >= 1} value={25} format="number" />} />
            <Mini label={t('apps.demos.marketplaces.buffer')} value={<Num on={b >= 1} value={2} format="number" />} />
            <Mini label={t('apps.demos.marketplaces.reserved')} value={<Num on={b >= 1} value={1} format="number" />} />
          </div>
          <Rise show={b >= 2} className={clsx(CARD, 'space-y-1')}>
            <Row label={t('apps.demos.marketplaces.pushed')} value={<b className="ecom-accent-text">22</b>} strong />
            <p className="text-xs text-foreground-muted">{t('apps.demos.marketplaces.pushCopy')}</p>
          </Rise>
          <Rise show={b >= 3} y={6} className="flex flex-wrap gap-1.5">
            {['Amazon', 'Flipkart', 'Myntra'].map(c => <Chip key={c} tone="ok">{t('apps.demos.marketplaces.pushedTo', { channel: c })}</Chip>)}
            <Chip tone="neutral">{t('apps.demos.marketplaces.ajioFile')}</Chip>
          </Rise>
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
