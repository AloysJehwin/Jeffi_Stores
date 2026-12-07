'use client'

import { useTranslations } from 'next-intl'
import { motion } from 'motion/react'
import clsx from 'clsx'
import { LayoutTemplate, ListChecks, CalendarClock, FileBarChart, Mail } from 'lucide-react'
import { useSampleDate, type DemoStep } from './kit'
import { CARD, EASE, Chip, Film, LineChart, Mini, Num, Press, Rise, Row, Week, useFilm } from './motion-b'

// the film tries each template on and settles on the first
const PICK = [0, 1, 2, 0, 0]
const HEADS = ['var(--org-burgundy)', 'var(--org-gold)', 'var(--org-sage-deep)']

export default function MailerDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const friday = `${sampleDate(10, 11, { weekday: 'short' })} 09:00`
  const STEPS: DemoStep[] = [
    { id: 'template', label: t('apps.demos.mailer.stepTemplate'), icon: LayoutTemplate },
    { id: 'list', label: t('apps.demos.mailer.stepList'), icon: ListChecks },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'report', label: t('apps.demos.mailer.stepReport'), icon: FileBarChart },
  ]
  const film = useFilm(STEPS, [4, 3, 4, 3])
  const b = film.beat
  const templates = [t('apps.demos.mailer.newsletter'), t('apps.demos.mailer.launch'), t('apps.demos.mailer.winBack')]
  return (
    <Film film={film} caption={t('apps.demos.mailer.caption')}>
      {film.step === 'template' && (
        <>
          <div className="grid shrink-0 grid-cols-3 gap-1.5 pt-2 sm:gap-2">
            {templates.map((name, i) => (
              <motion.div
                key={name}
                animate={{ y: PICK[b] === i ? -6 : 0 }}
                transition={{ duration: 0.4, ease: EASE }}
                className={clsx('flex h-48 min-w-0 flex-col gap-2 rounded-2xl border-2 p-1.5 transition-colors sm:p-2.5', PICK[b] === i ? 'ecom-accent-border org-rose' : 'border-border-default bg-surface-elevated')}
              >
                <span aria-hidden className="h-12 shrink-0 rounded-xl" style={{ background: HEADS[i] }} />
                {[100, 80, 90, 55].map(w => <span key={w} aria-hidden className="h-1.5 shrink-0 rounded-full org-sand" style={{ width: `${w}%` }} />)}
                <span className="mt-auto break-words font-display text-[11px] font-black sm:text-sm" title={name}>{name}</span>
              </motion.div>
            ))}
          </div>
          <Rise show={b >= 3}><Chip tone="warn">{`${t('apps.words.selected')} · ${templates[0]}`}</Chip></Rise>
        </>
      )}

      {film.step === 'list' && (
        <>
          <Rise show={b >= 1} x={-24} y={0} className={CARD}>
            <Row label={`${t('apps.demos.mailer.list')}: ${t('apps.demos.mailer.allCustomers')}`} value={<Num on={b >= 1} value={1208} format="number" />} />
          </Rise>
          <Rise show={b >= 2} x={-24} y={0} className={CARD}>
            <Row label={`${t('apps.demos.mailer.minus')}: ${t('apps.demos.mailer.unsubscribed')}`} value="−41" />
          </Rise>
          <Rise show={b >= 3} className="rounded-2xl p-4 org-rose">
            <p className="text-sm text-foreground-secondary">{t('apps.demos.mailer.sendingTo')}</p>
            <p className="font-display text-4xl font-black ecom-accent-text"><Num on={b >= 3} value={1167} format="number" /></p>
          </Rise>
        </>
      )}

      {film.step === 'schedule' && (
        <>
          <h3 className="font-display text-xl font-black">{t('apps.demos.mailer.newsletterTitle', { month: sampleDate(10, 1, { month: 'long' }) })}</h3>
          <p className="text-xs text-foreground-secondary sm:text-sm">{t('apps.demos.mailer.scheduleCopy')}</p>
          <Week day={i => ({
            className: i === 4 && b >= 1 ? 'org-rose ecom-accent-text' : 'bg-surface-elevated',
            below: i === 4 ? (
              <Rise show={b >= 2} y={-20} className="grid h-8 w-8 max-w-full place-items-center rounded-lg org-burgundy-bg"><Mail aria-hidden className="h-4 w-4" /></Rise>
            ) : undefined,
          })} />
          <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.mailer.scheduleFor', { when: friday })} doneLabel={t('apps.words.scheduled')} onClick={film.finish} />
          <Rise show={b >= 4} y={6}><Chip tone="ok">{`${friday} IST`}</Chip></Rise>
        </>
      )}

      {film.step === 'report' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.words.sent')} value={<Num on={b >= 1} value={1167} format="number" />} />
            <Mini label={t('apps.demos.mailer.opened')} value={<Num on={b >= 1} value={41} format="percent" />} accent />
            <Mini label={t('apps.demos.mailer.clicked')} value={<Num on={b >= 2} value={9} format="percent" />} />
            <Mini label={t('apps.demos.mailer.unsubscribed')} value={<Num on={b >= 2} value={0.3} format="percent" decimals={1} />} />
          </div>
          <p className="text-xs font-semibold text-foreground-muted">{t('apps.demos.mailer.openRate')}</p>
          <LineChart on={b >= 3} labels={['09:00', '21:00', '09:00']} series={[{ values: [1, 14, 24, 29, 34, 36, 39, 41], tone: 'burgundy' }]} />
        </>
      )}
    </Film>
  )
}
