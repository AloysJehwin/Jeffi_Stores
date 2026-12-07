'use client'

import { useTranslations } from 'next-intl'
import { motion, AnimatePresence } from 'motion/react'
import clsx from 'clsx'
import { IndianRupee, ShoppingBag, AlertTriangle, TrendingUp } from 'lucide-react'
import { useSampleDate, rs, type DemoStep } from './kit'
import { Avatar, CARD, EASE, Chip, Film, LineChart, Mini, Num, Rise, useFilm } from './motion-b'

const BARS = [38, 52, 44, 61, 58, 74, 69, 83, 77, 91, 88, 96]

export default function DashboardDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'revenue', label: t('apps.demos.dashboard.revenue'), icon: IndianRupee },
    { id: 'orders', label: t('apps.words.orders'), icon: ShoppingBag },
    { id: 'attention', label: t('apps.demos.dashboard.stepAttention'), icon: AlertTriangle },
    { id: 'trend', label: t('apps.demos.dashboard.stepTrend'), icon: TrendingUp },
  ]
  const alerts = [
    { text: t('apps.demos.dashboard.pendingOver', { count: 1, hours: 24 }), tone: 'warn' as const },
    { text: t('apps.demos.dashboard.lowProducts', { count: 2 }), tone: 'bad' as const },
    { text: t('apps.demos.dashboard.openReturns', { count: 1 }), tone: 'warn' as const },
    { text: t('apps.demos.dashboard.gstrDue', { count: 6 }), tone: 'neutral' as const },
  ]
  const film = useFilm(STEPS, [3, 3, 4, 2])
  const b = film.beat
  const orders = [
    { id: '#1043', who: 'Ananya Iyer', total: 2499, tone: 'warn' as const, status: t('apps.words.new') },
    { id: '#1042', who: 'Priya S.', total: 1198, tone: 'neutral' as const, status: b >= 3 ? t('apps.words.shipped') : t('apps.words.processing') },
    { id: '#1041', who: 'Rahul K.', total: 3199, tone: 'ok' as const, status: t('apps.words.delivered') },
  ]
  return (
    <Film film={film} caption={t('apps.demos.dashboard.caption')}>
      {film.step === 'revenue' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.words.today')} value={<Num on={b >= 1} value={18240} />} accent />
            <Mini label={t('apps.demos.dashboard.thisMonth')} value={<Num on={b >= 1} value={184200} />} />
            <Mini label={t('apps.demos.dashboard.aov')} value={<Num on={b >= 2} value={2160} />} />
            <Mini label={t('apps.demos.dashboard.grossMargin')} value={<Num on={b >= 2} value={50} format="percent" />} />
          </div>
          <p className="flex items-center gap-2 text-xs font-semibold text-foreground-muted">
            <span aria-hidden className="ecom-live-dot shrink-0" />
            {t('apps.demos.dashboard.live')}
          </p>
          <LineChart
            on={b >= 3}
            labels={[6, 7, 8, 9, 10, 11, 12].map(d => sampleDate(10, d, { weekday: 'narrow' }))}
            series={[{ values: [9.1, 12.4, 11.2, 15.3, 13.1, 16.9, 18.2], tone: 'burgundy' }]}
          />
        </>
      )}

      {film.step === 'orders' && (
        <div className="space-y-2">
          <AnimatePresence initial={false}>
            {(b >= 2 ? orders : orders.slice(1)).map(o => (
              <motion.div key={o.id} layout initial={{ opacity: 0, y: -24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }} className={clsx(CARD, 'flex items-center gap-3')}>
                <Avatar name={o.who} tone={orders.indexOf(o)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" title={`${o.id} · ${o.who}`}>{o.id} · {o.who}</p>
                  <p className="text-xs tabular-nums text-foreground-muted">{rs(o.total)}</p>
                </div>
                <Chip side tone={o.tone}>{o.status}</Chip>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {film.step === 'attention' && alerts.map((a, i) => (
        <Rise key={a.text} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center justify-between gap-3 text-xs sm:text-sm')}>
          <span className="min-w-0 break-words">{a.text}</span>
          <Chip side tone={a.tone}>{t('apps.demos.dashboard.open')}</Chip>
        </Rise>
      ))}

      {film.step === 'trend' && (
        <>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.dashboard.trendTitle', { count: 12 })}</p>
          <div aria-hidden className="flex min-h-0 flex-1 items-end gap-1.5 sm:gap-2">
            {BARS.map((h, i) => (
              <motion.div
                key={i}
                className="flex-1 rounded-t-lg"
                style={{ background: i === BARS.length - 1 ? 'var(--org-burgundy)' : i % 2 ? 'var(--org-gold)' : 'var(--org-rose-deep)' }}
                initial={film.still ? false : { height: '0%' }}
                animate={{ height: b >= 1 ? `${h}%` : '0%' }}
                transition={{ duration: 0.7, delay: i * 0.05, ease: EASE }}
              />
            ))}
          </div>
        </>
      )}
    </Film>
  )
}
