'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Link2, RefreshCw, TriangleAlert, TrendingUp } from 'lucide-react'
import { type DemoStep } from './kit'
import { CARD, Chip, Film, LineChart, Legend, Mini, Num, Press, Rise, useFilm } from './motion-b'

export default function GoogleMerchantDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'connect', label: t('apps.demos.googleMerchant.stepConnect'), icon: Link2 },
    { id: 'sync', label: t('apps.demos.googleMerchant.stepSync'), icon: RefreshCw },
    { id: 'issues', label: t('apps.demos.googleMerchant.stepIssues'), icon: TriangleAlert },
    { id: 'performance', label: t('apps.demos.googleMerchant.stepPerformance'), icon: TrendingUp },
  ]
  const film = useFilm(STEPS, [3, 4, 3, 3])
  const b = film.beat
  const issues = [
    { label: t('apps.demos.googleMerchant.issueGtin'), count: t('apps.demos.googleMerchant.products', { count: 3 }) },
    { label: t('apps.demos.googleMerchant.issueImage'), count: t('apps.demos.googleMerchant.oneProduct') },
  ]
  return (
    <Film film={film} caption={t('apps.demos.googleMerchant.caption')}>
      {film.step === 'connect' && (
        <>
          <h3 className="font-display text-xl font-black">Google Merchant Center</h3>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.googleMerchant.intro')}</p>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.googleMerchant.connect')} doneLabel={t('apps.demos.googleMerchant.connected')} onClick={film.finish} />
          <Rise show={b >= 3} y={6}><Chip tone="ok">{t('apps.demos.googleMerchant.account', { id: '123456789' })}</Chip></Rise>
        </>
      )}

      {film.step === 'sync' && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Mini label={t('apps.demos.googleMerchant.inFeed')} value={<Num on={b >= 1} value={48} format="number" />} />
            <Mini label={t('apps.words.approved')} value={<Num on={b >= 1} value={44} format="number" />} accent />
            <Mini label={t('apps.demos.googleMerchant.disapproved')} value={<Num on={b >= 1} value={4} format="number" />} />
          </div>
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.googleMerchant.syncNow')} doneLabel={t('apps.demos.googleMerchant.pushed', { count: 48 })} onClick={film.finish} />
          <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.googleMerchant.refreshed')}</Chip></Rise>
        </>
      )}

      {film.step === 'issues' && (
        <>
          {issues.map((it, i) => (
            <Rise key={it.label} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{it.label}</span>
              <Chip side tone="warn">{it.count}</Chip>
            </Rise>
          ))}
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.googleMerchant.issueCopy')}</p></Rise>
        </>
      )}

      {film.step === 'performance' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.demos.googleMerchant.freeClicks')} value={<Num on={b >= 1} value={1240} format="number" />} />
            <Mini label={t('apps.demos.googleMerchant.adClicks')} value={<Num on={b >= 1} value={860} format="number" />} accent />
          </div>
          <LineChart on={b >= 2} series={[{ values: [30, 38, 35, 48, 52, 60, 66], tone: 'burgundy' }, { values: [18, 22, 30, 28, 36, 40, 47], tone: 'gold' }]} />
          <Rise show={b >= 3}>
            <Legend items={[{ label: t('apps.demos.googleMerchant.freeClicks'), tone: 'burgundy' }, { label: t('apps.demos.googleMerchant.adClicks'), tone: 'gold' }]} />
          </Rise>
        </>
      )}
    </Film>
  )
}
