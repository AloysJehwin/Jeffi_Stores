'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Plug, FileUp, BarChart3, Wallet, FileSpreadsheet } from 'lucide-react'
import { rs, type DemoStep } from './kit'
import { CARD, Chip, Film, LineChart, Legend, Mini, Num, Press, Rise, useFilm } from './motion-b'

export default function MarketplaceAdsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'source', label: t('apps.demos.marketplaceAds.stepSource'), icon: Plug },
    { id: 'report', label: t('apps.demos.marketplaceAds.stepReport'), icon: FileUp },
    { id: 'results', label: t('apps.demos.marketplaceAds.stepResults'), icon: BarChart3 },
    { id: 'profit', label: t('apps.demos.marketplaceAds.stepProfit'), icon: Wallet },
  ]
  const film = useFilm(STEPS, [3, 3, 3, 3])
  const b = film.beat
  const products = [
    { name: 'Wireless Headphones', profit: 4320, tone: 'ok' as const },
    { name: 'Bluetooth Earbuds', profit: -380, tone: 'bad' as const },
  ]
  return (
    <Film film={film} caption={t('apps.demos.marketplaceAds.caption')}>
      {film.step === 'source' && (
        <>
          <Rise show={b >= 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">Amazon</span>
            <Chip side tone="ok">{t('apps.demos.marketplaceAds.synced')}</Chip>
          </Rise>
          {['Flipkart', 'Myntra', 'AJIO'].map((name, i) => (
            <Rise key={name} show={b >= 2} delay={i * 0.1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</span>
              <Chip side tone="neutral">{t('apps.demos.marketplaceAds.reports')}</Chip>
            </Rise>
          ))}
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.marketplaceAds.noApi')}</p></Rise>
        </>
      )}

      {film.step === 'report' && (
        <>
          <Rise show={b >= 1} className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-border-secondary p-4">
            <FileSpreadsheet aria-hidden className="h-6 w-6 shrink-0 ecom-accent-text" />
            <span className="min-w-0 truncate font-mono text-sm">ads-report.csv</span>
          </Rise>
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.marketplaceAds.import')} doneLabel={t('apps.demos.marketplaceAds.imported', { count: 240 })} onClick={film.finish} />
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.marketplaceAds.again')}</p></Rise>
        </>
      )}

      {film.step === 'results' && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Mini label={t('apps.demos.marketplaceAds.spend')} value={<Num on={b >= 1} value={12600} />} />
            <Mini label={t('apps.demos.marketplaceAds.adSales')} value={<Num on={b >= 1} value={72000} />} />
            <Mini label="ACoS" value={<Num on={b >= 2} value={17.5} format="percent" decimals={1} />} accent />
          </div>
          <LineChart on={b >= 2} series={[{ values: [30, 36, 34, 45, 52, 58, 66], tone: 'burgundy' }, { values: [8, 9, 9, 10, 11, 12, 12], tone: 'gold' }]} />
          <Rise show={b >= 3}>
            <Legend items={[{ label: t('apps.demos.marketplaceAds.adSales'), tone: 'burgundy' }, { label: t('apps.demos.marketplaceAds.spend'), tone: 'gold' }]} />
          </Rise>
        </>
      )}

      {film.step === 'profit' && (
        <>
          <p className="text-xs font-semibold text-foreground-muted">{t('apps.demos.marketplaceAds.profitAfterAds')}</p>
          {products.map((p, i) => (
            <Rise key={p.name} show={b >= i + 1} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
              <Chip side tone={p.tone}>{p.profit < 0 ? `-${rs(-p.profit)}` : rs(p.profit)}</Chip>
            </Rise>
          ))}
          <Rise show={b >= 3} y={6}><Chip tone="warn">{t('apps.demos.marketplaceAds.alert', { pct: 30 })}</Chip></Rise>
        </>
      )}
    </Film>
  )
}
