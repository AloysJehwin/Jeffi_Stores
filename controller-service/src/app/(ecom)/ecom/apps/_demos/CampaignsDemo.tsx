'use client'

import { useTranslations } from 'next-intl'
import { motion } from 'motion/react'
import clsx from 'clsx'
import { Users, PenLine, Send, BarChart3, Mail, MessageCircle } from 'lucide-react'
import { Zari } from '@controller/app/(ecom)/ecom/_ui/motion'
import { useSampleDate, rs, type DemoStep } from './kit'
import { Avatar, CARD, EASE, Chip, Film, Mini, Num, Press, Rise, Typed, useFilm } from './motion-b'

// recipients around the sender, in % of the stage
const FAN = [
  { name: 'Ananya Iyer', x: 12, y: 20 },
  { name: 'Dev P', x: 50, y: 12 },
  { name: 'Nisha R', x: 88, y: 20 },
  { name: 'Rahul K', x: 12, y: 80 },
  { name: 'Meera N', x: 50, y: 88 },
  { name: 'Arjun S', x: 88, y: 80 },
]

export default function CampaignsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const until = sampleDate(10, 31)
  const STEPS: DemoStep[] = [
    { id: 'audience', label: t('apps.demos.campaigns.stepAudience'), icon: Users },
    { id: 'compose', label: t('apps.demos.campaigns.stepCompose'), icon: PenLine },
    { id: 'send', label: t('apps.words.send'), icon: Send },
    { id: 'results', label: t('apps.demos.campaigns.stepResults'), icon: BarChart3 },
  ]
  const film = useFilm(STEPS, [4, 4, 4, 4])
  const b = film.beat
  const filters = [
    { label: t('apps.words.segment'), value: t('apps.demos.campaigns.segmentRule') },
    { label: t('apps.demos.campaigns.exclude'), value: t('apps.demos.campaigns.excludeRule') },
    { label: t('apps.words.channels'), value: `${t('apps.words.email')} + WhatsApp` },
  ]
  const orders = [
    { id: '#1057', who: 'Nisha R.', via: t('apps.words.email'), amount: 2499 },
    { id: '#1056', who: 'Dev P.', via: 'WhatsApp', amount: 1198 },
  ]
  return (
    <Film film={film} caption={t('apps.demos.campaigns.caption')}>
      {film.step === 'audience' && (
        <>
          {filters.map((f, i) => (
            <Rise key={f.label} show={b >= i + 1} x={-24} y={0} className={CARD}>
              <p className="text-[11px] text-foreground-muted">{f.label}</p>
              <p className="break-words text-sm">{f.value}</p>
            </Rise>
          ))}
          <div aria-hidden className="grid shrink-0 grid-cols-10 gap-1.5 sm:grid-cols-[repeat(20,minmax(0,1fr))]">
            {Array.from({ length: 40 }, (_, i) => (
              <motion.span
                key={i}
                className="h-2 rounded-full"
                style={{ background: i % 7 === 6 ? 'var(--org-gold)' : 'var(--org-burgundy)' }}
                initial={film.still ? false : { opacity: 0.15 }}
                animate={{ opacity: b >= 4 ? 1 : 0.15 }}
                transition={{ duration: 0.3, delay: b >= 4 ? i * 0.015 : 0 }}
              />
            ))}
          </div>
          <Rise show={b >= 4}><p className="font-display text-2xl font-black ecom-accent-text">{t('apps.demos.campaigns.people', { count: 412 })}</p></Rise>
        </>
      )}

      {film.step === 'compose' && (
        <div className={clsx(CARD, 'space-y-1.5')}>
          <Zari />
          <p className="text-[11px] text-foreground-muted">{t('apps.demos.campaigns.subject')}</p>
          <p className="break-words text-sm font-bold"><Typed text={t('apps.demos.campaigns.subjectLine', { tag: b >= 4 ? 'Ananya' : '{{first_name}}' })} on={b >= 1} /></p>
          <p className="text-[11px] text-foreground-muted">{t('apps.demos.campaigns.preview')}</p>
          <p className="break-words text-sm text-foreground-secondary"><Typed text={t('apps.demos.campaigns.previewText', { code: 'FESTIVE15', date: until })} on={b >= 2} /></p>
          <Rise show={b >= 3} className="rounded-2xl p-3 text-sm org-rose">{t('apps.demos.campaigns.body', { name: 'Ananya', code: 'FESTIVE15', date: until })}</Rise>
        </div>
      )}

      {film.step === 'send' && (
        <>
          <h3 className="break-words font-display text-lg font-black">{t('apps.demos.campaigns.sendTo', { count: 412 })}</h3>
          <div aria-hidden className="relative h-44 shrink-0">
            <span className="absolute left-1/2 top-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full org-burgundy-bg"><Send className="h-6 w-6" /></span>
            {FAN.map((p, i) => {
              const Icon = i % 2 ? MessageCircle : Mail
              return (
                <motion.span
                  key={`m-${p.name}`}
                  className="absolute grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full org-gold-soft"
                  initial={film.still ? false : { left: '50%', top: '50%', opacity: 0 }}
                  animate={b >= 2 ? { left: `${50 + (p.x - 50) * 0.6}%`, top: `${50 + (p.y - 50) * 0.6}%`, opacity: 1 } : { left: '50%', top: '50%', opacity: 0 }}
                  transition={{ duration: 0.7, delay: i * 0.08, ease: EASE }}
                >
                  <Icon className="h-3.5 w-3.5 ecom-accent-text" />
                </motion.span>
              )
            })}
            {FAN.map((p, i) => (
              <motion.span
                key={p.name}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                initial={film.still ? false : { opacity: 0.35 }}
                animate={{ opacity: b >= 3 ? 1 : 0.35 }}
                transition={{ duration: 0.4, delay: b >= 3 ? i * 0.08 : 0 }}
              >
                <Avatar name={p.name} tone={i} />
              </motion.span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Press pressed={b >= 1} done={b >= 3} label={t('apps.demos.campaigns.scheduleSend')} doneLabel={t('apps.words.scheduled')} onClick={film.finish} />
            <Rise show={b >= 4} y={6}><Chip tone="ok">{t('apps.demos.campaigns.tomorrowAt', { time: '10:00' })}</Chip></Rise>
          </div>
          <p className="hidden text-sm text-foreground-secondary sm:block">{t('apps.demos.campaigns.sendCopy')}</p>
        </>
      )}

      {film.step === 'results' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.words.delivered')} value={<Num on={b >= 1} value={98} format="percent" />} />
            <Mini label={t('apps.demos.campaigns.opened')} value={<Num on={b >= 1} value={46} format="percent" />} accent />
            <Mini label={t('apps.demos.campaigns.clicked')} value={<Num on={b >= 2} value={12} format="percent" />} />
            <Mini label={t('apps.words.orders')} value={<Num on={b >= 2} value={38400} />} />
          </div>
          {orders.map((o, i) => (
            <Rise key={o.id} show={b >= i + 3} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <Avatar name={o.who} tone={i + 1} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold" title={`${o.id} · ${o.who}`}>{o.id} · {o.who}</p>
                <p className="truncate text-xs text-foreground-muted">{o.via}</p>
              </div>
              <b className="shrink-0 text-sm tabular-nums">{rs(o.amount)}</b>
            </Rise>
          ))}
        </>
      )}
    </Film>
  )
}
