'use client'

import { useTranslations } from 'next-intl'
import { motion } from 'motion/react'
import clsx from 'clsx'
import { User, HeartPulse, Users, Zap, Mail, MessageCircle } from 'lucide-react'
import { useSampleDate, rs, type DemoStep } from './kit'
import { Avatar, CARD, EASE, Chip, Film, Mini, Num, Press, Rise, useFilm } from './motion-b'

export default function CrmDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'customer', label: t('apps.words.customer'), icon: User },
    { id: 'health', label: t('apps.demos.crm.stepHealth'), icon: HeartPulse },
    { id: 'segment', label: t('apps.words.segment'), icon: Users },
    { id: 'action', label: t('apps.demos.crm.stepAction'), icon: Zap },
  ]
  const film = useFilm(STEPS, [4, 2, 4, 5])
  const b = film.beat
  // newest first
  const events = [
    { text: t('apps.demos.crm.eventAsked'), when: sampleDate(10, 9) },
    { text: t('apps.demos.crm.eventOpened'), when: sampleDate(10, 6) },
    { text: t('apps.demos.crm.eventOrdered', { product: 'Wireless Headphones' }), when: sampleDate(9, 30) },
    { text: t('apps.demos.crm.eventVisit'), when: sampleDate(8, 14) },
  ]
  const segments = [
    { name: t('apps.demos.crm.champions'), count: 48, ltv: 12800, tone: 'ok' as const, health: t('apps.demos.crm.high') },
    { name: t('apps.demos.crm.loyal'), count: 131, ltv: 6100, tone: 'ok' as const, health: t('apps.demos.crm.good') },
    { name: t('apps.demos.crm.atRisk'), count: 64, ltv: 3900, tone: 'warn' as const, health: t('apps.demos.crm.low') },
    { name: t('apps.demos.crm.lost'), count: 207, ltv: 1400, tone: 'bad' as const, health: t('apps.demos.crm.churned') },
  ]
  const journey = [
    { icon: Mail, text: `${t('apps.demos.crm.day', { count: 0 })} · ${t('apps.words.email')}` },
    { icon: MessageCircle, text: `${t('apps.demos.crm.day', { count: 3 })} · WhatsApp · ${t('apps.words.pctOff', { pct: '10%' })}` },
  ]
  return (
    <Film film={film} caption={t('apps.demos.crm.caption')}>
      {film.step === 'customer' && (
        <>
          <div className={clsx(CARD, 'flex items-center gap-3')}>
            <Avatar name="Ananya Iyer" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold" title="Ananya Iyer">Ananya Iyer</p>
              <p className="break-words text-xs text-foreground-muted">{t('apps.words.orders')}: {t('apps.demos.crm.ordersSummary', { orders: 6, count: 12 })}</p>
            </div>
            <div className="flex max-w-[45%] shrink-0 flex-col items-end text-right">
              <p className="max-w-full truncate text-[11px] text-foreground-muted" title={t('apps.demos.crm.lifetimeValue')}>{t('apps.demos.crm.lifetimeValue')}</p>
              <p className="text-sm font-bold ecom-accent-text"><Num on={b >= 1} value={14230} /></p>
            </div>
          </div>
          <div className="relative space-y-1.5 pl-6 sm:space-y-2">
            <span aria-hidden className="absolute bottom-3 left-2 top-3 w-px" style={{ background: 'var(--org-gold)' }} />
            {events.map((e, i) => (
              <Rise key={e.when} show={b >= i + 1} x={-16} y={0} className="relative">
                <span aria-hidden className="absolute -left-5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full org-burgundy-bg" />
                <div className={clsx(CARD, '!py-1.5')}>
                  <p className="break-words text-xs sm:text-sm">{e.text}</p>
                  <p className="text-[11px] text-foreground-muted">{e.when}</p>
                </div>
              </Rise>
            ))}
          </div>
        </>
      )}

      {film.step === 'health' && (
        <>
          <div className="relative h-36 w-36 shrink-0 self-center">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
              <circle cx={60} cy={60} r={50} fill="none" stroke="var(--org-sand)" strokeWidth={10} />
              <motion.circle
                cx={60}
                cy={60}
                r={50}
                fill="none"
                stroke="var(--org-burgundy)"
                strokeWidth={10}
                strokeLinecap="round"
                initial={film.still ? false : { pathLength: 0 }}
                animate={{ pathLength: b >= 1 ? 0.82 : 0 }}
                transition={{ duration: 1.1, ease: EASE }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-4xl font-black ecom-accent-text"><Num on={b >= 1} value={82} format="number" /></span>
              <span className="text-xs text-foreground-muted">{t('apps.demos.crm.health')}</span>
            </div>
          </div>
          <Rise show={b >= 2} className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.demos.crm.recency')} value={t('apps.demos.crm.daysShort', { count: 12 })} />
            <Mini label={t('apps.demos.crm.frequency')} value="6" />
          </Rise>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.crm.scoreNote')}</p>
        </>
      )}

      {film.step === 'segment' && segments.map((s, i) => (
        <Rise key={s.name} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-bold">{s.name}</p>
            <p className="break-words text-xs text-foreground-muted">{t('apps.demos.crm.customers')}: {s.count} · {t('apps.demos.crm.avgLtv')} {rs(s.ltv)}</p>
          </div>
          <Chip side tone={s.tone}>{s.health}</Chip>
        </Rise>
      ))}

      {film.step === 'action' && (
        <>
          <h3 className="font-display text-lg font-black">{t('apps.demos.crm.winBackTitle', { count: 64 })}</h3>
          {journey.map((j, i) => {
            const Icon = j.icon
            return (
              <Rise key={j.text} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex items-center gap-3 text-sm')}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full org-rose"><Icon aria-hidden className="h-4 w-4 ecom-accent-text" /></span>
                <span className="min-w-0 break-words">{j.text}</span>
              </Rise>
            )
          })}
          <Press pressed={b >= 3} done={b >= 4} label={t('apps.demos.crm.startJourney')} doneLabel={t('apps.demos.crm.journeyStarted')} onClick={film.finish} />
          <Rise show={b >= 5} y={6}><Chip tone="ok">{t('apps.demos.crm.enrolled', { count: 64 })}</Chip></Rise>
          <p className="hidden text-sm text-foreground-secondary sm:block">{t('apps.demos.crm.winBackCopy')}</p>
        </>
      )}
    </Film>
  )
}
