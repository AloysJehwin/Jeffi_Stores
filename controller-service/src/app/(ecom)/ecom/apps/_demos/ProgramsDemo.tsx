'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Award, Share2, Cake, BarChart3 } from 'lucide-react'
import { useSampleDate, rs, type DemoStep } from './kit'
import { Avatar, CARD, Chip, Film, LineChart, Legend, Meter, Mini, Num, Rise, Row, TickRow, useFilm } from './motion-b'

export default function ProgramsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'loyalty', label: t('apps.demos.programs.stepLoyalty'), icon: Award },
    { id: 'referral', label: t('apps.demos.programs.stepReferral'), icon: Share2 },
    { id: 'birthday', label: t('apps.demos.programs.stepBirthday'), icon: Cake },
    { id: 'overview', label: t('apps.demos.programs.stepOverview'), icon: BarChart3 },
  ]
  const film = useFilm(STEPS, [4, 4, 3, 3])
  const b = film.beat
  const tiers = [
    { name: t('apps.demos.programs.tierBronze'), rate: 1, pct: 25 },
    { name: t('apps.demos.programs.tierSilver'), rate: 1.25, pct: 50 },
    { name: t('apps.demos.programs.tierGold'), rate: 1.5, pct: 75 },
    { name: t('apps.demos.programs.tierPlatinum'), rate: 2, pct: 100 },
  ]
  const referral = [
    t('apps.demos.programs.refShare', { name: 'Ananya' }),
    t('apps.demos.programs.refSignup', { name: 'Rahul' }),
    t('apps.demos.programs.refDelivered', { name: 'Rahul' }),
    t('apps.demos.programs.refReward', { name: 'Ananya', points: 100 }),
  ]
  const birthdays = [
    { name: 'Meera N.', date: sampleDate(10, 14) },
    { name: 'Dev P.', date: sampleDate(10, 19) },
  ]
  return (
    <Film film={film} caption={t('apps.demos.programs.caption')}>
      {film.step === 'loyalty' && (
        <>
          <Rise show={b >= 1} className={clsx(CARD, 'space-y-1')}>
            <Row label={t('apps.demos.programs.spendPerPoint')} value={rs(50)} />
            <Row label={t('apps.demos.programs.pointValue')} value={rs(1)} />
          </Rise>
          <div className="space-y-2">
            {tiers.map((tier, i) => (
              <Meter key={tier.name} label={tier.name} value={t('apps.demos.programs.earningRate', { rate: tier.rate })} pct={tier.pct} on={b >= 2} delay={i * 0.12} gold={i === 2} />
            ))}
          </div>
          <Rise show={b >= 3} className={clsx(CARD, 'flex items-center gap-3')}>
            <Avatar name="Ananya Iyer" tone={2} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">Ananya Iyer</p>
              <p className="truncate text-xs text-foreground-muted">{t('apps.demos.programs.memberLine', { tier: tiers[2].name, points: 480 })}</p>
            </div>
            <Rise show={b >= 4} y={6}><Chip side tone="ok">{t('apps.demos.programs.redeemed', { points: 200, amount: rs(200) })}</Chip></Rise>
          </Rise>
        </>
      )}

      {film.step === 'referral' && (
        <>
          {referral.map((line, i) => (
            <TickRow key={line} state={b > i ? 'done' : b === i ? 'busy' : 'todo'}>{line}</TickRow>
          ))}
          <Rise show={b >= 4}><p className="text-sm text-foreground-secondary">{t('apps.demos.programs.refNote')}</p></Rise>
        </>
      )}

      {film.step === 'birthday' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Mini label={t('apps.demos.programs.onFile')} value={<Num on={b >= 1} value={312} format="number" />} />
            <Mini label={t('apps.demos.programs.next30')} value={<Num on={b >= 1} value={18} format="number" />} accent />
          </div>
          <p className="text-xs font-semibold text-foreground-muted">{t('apps.demos.programs.comingUp')}</p>
          {birthdays.map((p, i) => (
            <Rise key={p.name} show={b >= i + 2} x={24} y={0} className={clsx(CARD, 'flex items-center gap-3')}>
              <Avatar name={p.name} tone={i + 1} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{p.name}</p>
                <p className="text-xs text-foreground-muted">{p.date}</p>
              </div>
              <Chip side tone="neutral">{t('apps.demos.programs.greeting')}</Chip>
            </Rise>
          ))}
        </>
      )}

      {film.step === 'overview' && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Mini label={t('apps.demos.programs.issued')} value={<Num on={b >= 1} value={12400} format="number" />} />
            <Mini label={t('apps.demos.programs.redeemedPoints')} value={<Num on={b >= 1} value={4100} format="number" />} accent />
            <Mini label={t('apps.demos.programs.members')} value={<Num on={b >= 1} value={286} format="number" />} />
          </div>
          <LineChart on={b >= 2} series={[{ values: [20, 34, 41, 38, 55, 62, 70], tone: 'burgundy' }, { values: [6, 10, 14, 18, 22, 30, 34], tone: 'gold' }]} />
          <Rise show={b >= 3}>
            <Legend items={[{ label: t('apps.demos.programs.legendIssued'), tone: 'burgundy' }, { label: t('apps.demos.programs.legendRedeemed'), tone: 'gold' }]} />
          </Rise>
        </>
      )}
    </Film>
  )
}
