'use client'

import { useTranslations } from 'next-intl'
import { Layers, UserCheck, Eye } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, useSampleDate, type DemoStep } from './kit'
import { Art, Bar, Chip, Film, Head, Row, Show, Stamp, Status, useSample } from './motion-a'

const LIST_PRICE = 3199
const TIER_PRICE = Math.round(LIST_PRICE * 0.72)
const MOQ = 100

export default function B2bPricingDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const { item } = useSample()
  const monthYear = (month: number) => sampleDate(month, 1, { month: 'short', year: 'numeric' })
  const STEPS: DemoStep[] = [
    { id: 'tiers', label: t('apps.demos.b2bPricing.stepTiers'), icon: Layers },
    { id: 'assign', label: t('apps.demos.b2bPricing.stepAssign'), icon: UserCheck },
    { id: 'buyer', label: t('apps.demos.b2bPricing.stepBuyer'), icon: Eye },
  ]
  const retail = t('apps.demos.b2bPricing.retail')
  const wholesale = t('apps.demos.b2bPricing.wholesale')
  const distributor = t('apps.demos.b2bPricing.distributor')
  const tiers = [
    { name: retail, off: 0, moq: 1, buyers: '—' },
    { name: wholesale, off: 15, moq: 20, buyers: '6' },
    { name: distributor, off: 28, moq: MOQ, buyers: '2' },
  ]
  const buyers = [
    { name: 'Meridian Cafés', tier: wholesale, tone: 'warn', since: monthYear(10) },
    { name: 'Blue Door Studio', tier: distributor, tone: 'bad', since: monthYear(8) },
    { name: 'Kaveri Home Studio', tier: wholesale, tone: 'warn', since: monthYear(11) },
  ] as const
  return (
    <Film steps={STEPS} beats={[4, 5, 5]} caption={step => (step === 'buyer' ? 'novastore.business' : t('apps.demos.b2bPricing.caption'))}>
      {(step, beat) => (
        <>
          {step === 'tiers' && (
            <>
              <Head title={t('apps.demos.b2bPricing.stepTiers')} />
              <div className="space-y-3">
                {tiers.map((tier, i) => (
                  <Show key={tier.name} when={beat > i} x={-24} y={0} className="rounded-2xl bg-surface-elevated p-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-sm font-semibold text-foreground">{tier.name}</span>
                      <CountUp value={beat > i ? tier.off : 0} format="percent" duration={0.6} className="shrink-0 font-display text-xl font-black ecom-accent-text" />
                    </div>
                    <Bar pct={beat > i ? tier.off * 3 : 0} className="mt-1.5" />
                    <p className="mt-1.5 flex justify-between gap-3 text-xs text-foreground-muted">
                      <span className="shrink-0">MOQ {tier.moq}</span>
                      <span className="min-w-0 truncate">{t('apps.demos.b2bPricing.buyers')}: {tier.buyers}</span>
                    </p>
                  </Show>
                ))}
              </div>
            </>
          )}

          {step === 'assign' && (
            <>
              <Head title={t('apps.demos.b2bPricing.stepAssign')} />
              <div className="space-y-2">
                {buyers.map((b, i) => {
                  const set = beat >= 2 + i
                  return (
                    <Show key={b.name} when={beat >= 1} delay={i * 0.08}>
                      <Row
                        lead={<span className="grid h-10 w-10 shrink-0 place-items-center rounded-full org-rose font-display text-sm font-black org-burgundy-text">{b.name[0]}</span>}
                        title={b.name}
                        sub={`${t('apps.demos.b2bPricing.since')} ${b.since}`}
                        right={<Status tone={set ? b.tone : 'neutral'} label={set ? b.tier : retail} />}
                      />
                    </Show>
                  )
                })}
              </div>
            </>
          )}

          {step === 'buyer' && (
            <div className="grid h-full grid-cols-1 place-items-center">
              <div className="w-full max-w-xs rounded-[2rem] org-sand p-4">
                <div className="relative grid h-36 place-items-center rounded-2xl org-rose">
                  <Art kind="lamp" className="h-28 w-28" />
                  <Stamp when={beat >= 2} className="absolute right-2 top-2"><Chip tone="bad">{distributor}</Chip></Stamp>
                </div>
                <p className="mt-3 font-display text-lg font-black leading-tight text-foreground">{item('lamp')}</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <CountUp value={beat >= 2 ? TIER_PRICE : LIST_PRICE} format="inr" duration={0.8} className="font-display text-2xl font-black ecom-accent-text" />
                  <s className="text-sm text-foreground-muted">{rs(LIST_PRICE)}</s>
                </div>
                <p className="text-xs text-foreground-muted">{t('apps.demos.b2bPricing.moqNote', { moq: MOQ })}</p>
                <Show when={beat >= 3} className="mt-3 flex items-baseline justify-between gap-3 rounded-2xl bg-surface-elevated px-3 py-2">
                  <span className="min-w-0 truncate text-xs text-foreground-secondary">{t('apps.words.qty')} {MOQ} · {t('apps.words.total')}</span>
                  <CountUp value={beat >= 4 ? TIER_PRICE * MOQ : 0} format="inr" className="shrink-0 text-sm font-bold text-foreground" />
                </Show>
              </div>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
