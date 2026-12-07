'use client'

import { useTranslations } from 'next-intl'
import { motion } from 'motion/react'
import clsx from 'clsx'
import { Users, Globe, FileText, Target } from 'lucide-react'
import { useSampleDate, type DemoStep } from './kit'
import { CARD, EASE, Film, Legend, LineChart, Meter, Mini, Num, Rise, useFilm } from './motion-b'

const FUNNEL = ['var(--org-burgundy)', 'var(--org-burgundy-bright)', 'var(--org-gold)', 'var(--org-gold-deep)']

export default function TrafficDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'visitors', label: t('apps.demos.traffic.stepVisitors'), icon: Users },
    { id: 'sources', label: t('apps.demos.traffic.stepSources'), icon: Globe },
    { id: 'pages', label: t('apps.demos.traffic.stepPages'), icon: FileText },
    { id: 'conv', label: t('apps.demos.traffic.stepConversions'), icon: Target },
  ]
  const sources: [string, number][] = [['Instagram', 42], ['Google', 31], [t('apps.demos.traffic.direct'), 18], ['WhatsApp', 9]]
  const funnel: [string, number][] = [[t('apps.demos.traffic.visited'), 100], [t('apps.demos.traffic.viewedProduct'), 61], [t('apps.demos.traffic.addedToCart'), 14], [t('apps.words.paid'), 3.2]]
  const pages = [
    { path: '/products/wireless-headphones', views: 2104, time: '1:48', pct: 100 },
    { path: '/', views: 1870, time: '0:52', pct: 89 },
    { path: '/collections/audio', views: 934, time: '1:12', pct: 44 },
  ]
  const film = useFilm(STEPS, [3, 2, 3, 4])
  const b = film.beat
  return (
    <Film film={film} caption={t('apps.demos.traffic.caption')}>
      {film.step === 'visitors' && (
        <>
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold">
              <span aria-hidden className="ecom-live-dot shrink-0" />
              <span className="truncate" title={t('apps.demos.traffic.now')}>{t('apps.demos.traffic.now')}</span>
            </span>
            <span className="font-display text-2xl font-black ecom-accent-text"><Num on={b >= 1} value={37} format="number" /></span>
          </div>
          <LineChart
            on={b >= 1}
            labels={[7, 8, 9, 10, 11, 12, 13].map(d => sampleDate(10, d, { weekday: 'narrow' }))}
            series={[{ values: [1010, 1180, 1090, 1360, 1330, 1656, 1284], tone: 'burgundy' }, { values: [860, 940, 1000, 1060, 1140, 1290, 1190], tone: 'gold' }]}
          />
          <Legend items={[{ label: t('apps.words.days', { count: 7 }), tone: 'burgundy' }, { label: t('apps.demos.traffic.lastWeek'), tone: 'gold' }]} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Mini label={t('apps.words.today')} value={<Num on={b >= 2} value={1284} format="number" />} accent />
            <Mini label={t('apps.words.days', { count: 7 })} value={<Num on={b >= 2} value={8910} format="number" />} />
            <Mini label={t('apps.demos.traffic.mobile')} value={<Num on={b >= 3} value={71} format="percent" />} />
            <Mini label={t('apps.demos.traffic.bounce')} value={<Num on={b >= 3} value={34} format="percent" />} />
          </div>
        </>
      )}

      {film.step === 'sources' && (
        <div className={clsx(CARD, 'space-y-4 !py-4')}>
          {sources.map(([name, pct], i) => (
            <Meter key={name} label={name} value={<Num on={b >= 1} value={pct} format="percent" />} pct={pct} on={b >= 1} delay={i * 0.12} gold={i % 2 === 1} />
          ))}
        </div>
      )}

      {film.step === 'pages' && (
        <>
          <div className="flex justify-between gap-3 px-3 text-xs font-semibold text-foreground-muted">
            <span>{t('apps.demos.traffic.page')}</span>
            <span>{t('apps.demos.traffic.views')}</span>
          </div>
          {pages.map((p, i) => (
            <Rise key={p.path} show={b >= i + 1} x={-24} y={0} className={CARD}>
              <Meter label={<span className="font-mono text-xs" title={p.path}>{p.path}</span>} value={<Num on={b >= i + 1} value={p.views} format="number" />} pct={p.pct} on={b >= i + 1} />
              <p className="mt-1 text-xs text-foreground-muted">{t('apps.demos.traffic.avgTime')}: {p.time}</p>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'conv' && funnel.map(([name, pct], i) => (
        <Rise key={name} show={b >= i + 1}>
          <div className="mb-1 flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={name}>{name}</span>
            <span className="shrink-0 tabular-nums text-foreground-secondary">{pct}%</span>
          </div>
          <motion.div
            aria-hidden
            className="mx-auto h-7 rounded-xl"
            style={{ background: FUNNEL[i] }}
            initial={film.still ? false : { width: '0%' }}
            animate={{ width: b >= i + 1 ? `${Math.max(pct, 12)}%` : '0%' }}
            transition={{ duration: 0.7, ease: EASE }}
          />
        </Rise>
      ))}
    </Film>
  )
}
