'use client'

import { useTranslations } from 'next-intl'
import { motion } from 'motion/react'
import clsx from 'clsx'
import { Landmark, ShieldCheck, CalendarClock, Banknote } from 'lucide-react'
import { Zari } from '@controller/app/(ecom)/ecom/_ui/motion'
import { useSampleDate, rs, type DemoStep } from './kit'
import { CARD, EASE, Chip, Film, Num, Press, Rise, Typed, Week, useFilm } from './motion-b'

const GOLD = { background: 'var(--org-gold)' }

export default function PayoutsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'bank', label: t('apps.demos.payouts.stepBank'), icon: Landmark },
    { id: 'verify', label: t('apps.demos.payouts.stepVerify'), icon: ShieldCheck },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'paid', label: t('apps.demos.payouts.stepPaid'), icon: Banknote },
  ]
  const film = useFilm(STEPS, [3, 4, 3, 5])
  const b = film.beat
  const account = [
    { label: t('apps.demos.payouts.accountHolder'), value: 'Nova Retail LLP' },
    { label: t('apps.demos.payouts.accountNumber'), value: '•••• •••• 4421' },
    { label: 'IFSC', value: 'TEAK0001234' },
  ]
  const rules = [
    { label: t('apps.demos.payouts.cycle'), value: t('apps.demos.payouts.daily') },
    { label: t('apps.demos.payouts.minimum'), value: rs(500) },
    { label: t('apps.demos.payouts.codRemittance'), value: t('apps.demos.payouts.weeklyFridays') },
  ]
  const paid = [
    { date: sampleDate(10, 12), amount: 9310, ref: 'UTR 4123…', tone: 'ok' as const, tag: t('apps.words.paid') },
    { date: sampleDate(10, 11), amount: 6480, ref: 'UTR 4098…', tone: 'ok' as const, tag: t('apps.words.paid') },
    { date: sampleDate(10, 13), amount: 2450, ref: '—', tone: 'warn' as const, tag: t('apps.words.scheduled') },
  ]
  return (
    <Film film={film} caption={t('apps.demos.payouts.caption')}>
      {film.step === 'bank' && (
        <Rise y={24} className="w-full max-w-sm shrink-0 self-center rounded-[1.5rem] p-5 org-band-burgundy">
          <Zari />
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="font-display text-lg font-black">Teak Bank</span>
            <span aria-hidden className="h-7 w-10 shrink-0 rounded-md" style={GOLD} />
          </div>
          <dl className="mt-4 space-y-3">
            {account.map((a, i) => (
              <div key={a.label}>
                <dt className="text-[11px] opacity-70">{a.label}</dt>
                <dd className="truncate font-mono text-base" title={a.value}><Typed chars text={a.value} on={b >= i + 1} /></dd>
              </div>
            ))}
          </dl>
        </Rise>
      )}

      {film.step === 'verify' && (
        <>
          <h3 className="font-display text-xl font-black">{t('apps.demos.payouts.pennyTitle')}</h3>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.payouts.pennyCopy', { amount: rs(1) })}</p>
          <div className="flex items-center gap-2 py-3">
            <span className={clsx(CARD, 'max-w-[38%] shrink-0 truncate text-xs font-semibold')} title={t('apps.demos.payouts.yourStore')}>{t('apps.demos.payouts.yourStore')}</span>
            <div className="relative mx-4 h-8 min-w-0 flex-1">
              <span aria-hidden className="absolute inset-x-0 top-1/2 h-px" style={GOLD} />
              <motion.span
                className="absolute top-1/2 grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-xs font-bold"
                style={GOLD}
                initial={film.still ? false : { left: '0%' }}
                animate={{ left: b >= 2 ? '100%' : '0%' }}
                transition={{ duration: 1, ease: EASE }}
              >
                {rs(1)}
              </motion.span>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-semibold org-band-burgundy"><Landmark aria-hidden className="h-4 w-4" /> ••4421</span>
          </div>
          <Press pressed={b >= 1} done={b >= 3} label={t('apps.demos.payouts.verifyAccount')} doneLabel={t('apps.words.verified')} onClick={film.finish} />
          <Rise show={b >= 4}><Chip tone="ok">{t('apps.demos.payouts.nameMatched', { name: 'NOVA RETAIL LLP' })}</Chip></Rise>
        </>
      )}

      {film.step === 'schedule' && (
        <>
          {rules.map((r, i) => (
            <Rise key={r.label} show={b >= i + 1} x={-24} y={0} className={clsx(CARD, 'flex flex-wrap items-center justify-between gap-x-3 text-sm')}>
              <span className="min-w-0 break-words text-foreground-muted">{r.label}</span>
              <b className="min-w-0 break-words">{r.value}</b>
            </Rise>
          ))}
          <Rise show={b >= 1} delay={0.2}>
            <Week day={i => ({
              className: i < 5 ? 'org-burgundy-bg' : 'org-sand',
              below: i < 5 ? <Banknote aria-hidden className="h-4 w-4" /> : undefined,
            })} />
          </Rise>
        </>
      )}

      {film.step === 'paid' && (
        <>
          <div className="flex items-center gap-2">
            <div className={clsx(CARD, 'max-w-[38%] shrink-0')}>
              <p className="truncate text-[11px] text-foreground-muted" title={t('apps.demos.payouts.yourStore')}>{t('apps.demos.payouts.yourStore')}</p>
              <p className="text-sm font-bold tabular-nums">{rs(2450)}</p>
            </div>
            <div aria-hidden className="relative mx-2 h-6 min-w-0 flex-1">
              <span className="absolute inset-x-0 top-1/2 h-px" style={GOLD} />
              {film.live && b >= 1 && [0, 1, 2].map(i => (
                <motion.span
                  key={i}
                  className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={GOLD}
                  initial={{ left: '0%', opacity: 0 }}
                  animate={{ left: ['0%', '100%'], opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 1.5, delay: i * 0.5, repeat: Infinity, ease: 'linear' }}
                />
              ))}
            </div>
            <div className="shrink-0 rounded-2xl px-3 py-2.5 org-band-burgundy">
              <p className="text-[11px] opacity-70">Teak ••4421</p>
              <p className="text-sm font-bold"><Num on={b >= 2} value={9310} /></p>
            </div>
          </div>
          {paid.map((p, i) => (
            <Rise key={p.date} show={b >= i + 3} y={16} className={clsx(CARD, 'flex items-center gap-3')}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{p.date}</p>
                <p className="truncate text-xs text-foreground-muted">{t('apps.demos.payouts.reference')}: {p.ref}</p>
              </div>
              <div className="flex max-w-[55%] shrink-0 flex-col items-end text-right">
                <p className="text-sm font-bold tabular-nums">{rs(p.amount)}</p>
                <Chip tone={p.tone}>{p.tag}</Chip>
              </div>
            </Rise>
          ))}
        </>
      )}
    </Film>
  )
}
