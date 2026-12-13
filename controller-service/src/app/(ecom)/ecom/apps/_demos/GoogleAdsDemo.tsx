'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Link2, Megaphone, BarChart3, Users } from 'lucide-react'
import { type DemoStep } from './kit'
import { CARD, Chip, Film, LineChart, Legend, Mini, Num, Press, Rise, useFilm } from './motion-b'

export default function GoogleAdsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'connect', label: t('apps.demos.googleAds.stepConnect'), icon: Link2 },
    { id: 'campaign', label: t('apps.demos.googleAds.stepCampaign'), icon: Megaphone },
    { id: 'results', label: t('apps.demos.googleAds.stepResults'), icon: BarChart3 },
    { id: 'audiences', label: t('apps.demos.googleAds.stepAudiences'), icon: Users },
  ]
  const film = useFilm(STEPS, [3, 4, 3, 3])
  const b = film.beat
  const types = [t('apps.demos.googleAds.typeSearch'), t('apps.demos.googleAds.typeShopping'), t('apps.demos.googleAds.typePmax'), t('apps.demos.googleAds.typeDemandGen')]
  const lists = [
    { name: t('apps.demos.googleAds.repeat'), count: 214 },
    { name: t('apps.demos.googleAds.lapsed'), count: 96 },
    { name: t('apps.demos.googleAds.recent'), count: 58 },
  ]
  return (
    <Film film={film} caption={t('apps.demos.googleAds.caption')}>
      {film.step === 'connect' && (
        <>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.googleAds.intro')}</p>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.googleAds.connect')} doneLabel={t('apps.demos.googleAds.connected')} onClick={film.finish} />
          <Rise show={b >= 3} y={6} className="flex flex-wrap gap-2">
            <Chip tone="ok">{t('apps.demos.googleAds.account', { name: 'Nova Shop', id: '123-456-7890' })}</Chip>
            <Chip tone="neutral">{t('apps.demos.googleAds.synced')}</Chip>
          </Rise>
        </>
      )}

      {film.step === 'campaign' && (
        <>
          <div className="flex flex-wrap gap-2">
            {types.map((type, i) => (
              <span key={type} className={clsx('max-w-full truncate rounded-full px-4 py-2 text-sm font-semibold transition-colors duration-500', i === 1 && b >= 1 ? 'org-burgundy-bg' : 'bg-surface-elevated')}>{type}</span>
            ))}
          </div>
          <Rise show={b >= 1}><p className="text-sm text-foreground-secondary">{t('apps.demos.googleAds.shoppingHint')}</p></Rise>
          <Rise show={b >= 2} className={CARD}>
            <p className="text-[11px] text-foreground-muted">{t('apps.demos.googleAds.budget')}</p>
            <p className="text-sm font-semibold">{t('apps.demos.googleAds.perDay', { amount: '₹500' })}</p>
          </Rise>
          <Press pressed={b >= 3} done={b >= 4} label={t('apps.demos.googleAds.check')} doneLabel={t('apps.demos.googleAds.checked')} onClick={film.finish} />
        </>
      )}

      {film.step === 'results' && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Mini label={t('apps.demos.googleAds.cost')} value={<Num on={b >= 1} value={18400} />} />
            <Mini label={t('apps.demos.googleAds.clicks')} value={<Num on={b >= 1} value={2310} format="number" />} />
            <Mini label={t('apps.demos.googleAds.conversions')} value={<Num on={b >= 1} value={64} format="number" />} />
            <Mini label="ROAS" value={<><Num on={b >= 1} value={4.2} format="number" decimals={1} />x</>} accent />
          </div>
          <LineChart on={b >= 2} series={[{ values: [40, 52, 48, 63, 70, 82, 95], tone: 'burgundy' }, { values: [12, 14, 15, 17, 18, 20, 22], tone: 'gold' }]} />
          <Rise show={b >= 3}>
            <Legend items={[{ label: t('apps.demos.googleAds.conversionValue'), tone: 'burgundy' }, { label: t('apps.demos.googleAds.cost'), tone: 'gold' }]} />
          </Rise>
        </>
      )}

      {film.step === 'audiences' && (
        <>
          {lists.map((l, i) => (
            <Rise key={l.name} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{l.name}</span>
              {i === 2 && <Chip side tone="warn">{t('apps.demos.googleAds.excluded')}</Chip>}
              <b className="shrink-0 text-sm tabular-nums">{l.count}</b>
            </Rise>
          ))}
          <Rise show={b >= 3}><p className="text-sm text-foreground-secondary">{t('apps.demos.googleAds.listsCopy')}</p></Rise>
        </>
      )}
    </Film>
  )
}
