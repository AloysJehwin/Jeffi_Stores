'use client'

import { useTranslations } from 'next-intl'
import { TicketPercent, SlidersHorizontal, Radio, BarChart3 } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, useSampleDate, type DemoStep } from './kit'
import { Bar, Cell, Chip, Figure, Film, Head, Press, Row, Show, Stamp, Tick, Typed, useSample } from './motion-a'

const CODE = 'FESTIVE15'
const CART = 1899
const SAVED = Math.round(CART * 0.15)

function Ticket({ typing, off, note }: { typing: boolean; off: string; note: string }) {
  const notch = <span aria-hidden className="absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full org-frame" />
  return (
    <div className="relative rounded-3xl org-band-burgundy px-6 py-5 text-center">
      <span className="absolute -left-3 inset-y-0 w-6">{notch}</span>
      <span className="absolute -right-3 inset-y-0 w-6">{notch}</span>
      <p className="font-mono text-2xl font-black tracking-[0.2em] sm:text-3xl"><Typed text={CODE} run={typing} ms={70} /></p>
      <div aria-hidden className="my-3 border-t-2 border-dashed" style={{ borderColor: 'var(--org-gold)' }} />
      <p className="font-display text-xl font-black">{off}</p>
      <p className="mt-0.5 text-xs">{note}</p>
    </div>
  )
}

export default function CouponsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const { cat } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.coupons.stepCreate'), icon: TicketPercent },
    { id: 'rules', label: t('apps.demos.coupons.stepRules'), icon: SlidersHorizontal },
    { id: 'live', label: t('apps.demos.coupons.stepLive'), icon: Radio },
    { id: 'stats', label: t('apps.demos.coupons.stepStats'), icon: BarChart3 },
  ]
  const off = t('apps.words.pctOff', { pct: '15%' })
  const rules = [
    { label: t('apps.demos.coupons.minCart'), value: rs(999) },
    { label: t('apps.demos.coupons.usageCap'), value: '200' },
    { label: t('apps.demos.coupons.perCustomer'), value: '1' },
    { label: t('apps.demos.coupons.valid'), value: t('apps.words.dayRange', { from: '12', to: '31', month: sampleDate(10, 12, { month: 'short' }) }) },
    { label: t('apps.demos.coupons.appliesTo'), value: `${cat('textiles')} · ${cat('lighting')}` },
  ]
  return (
    <Film steps={STEPS} beats={[4, 5, 4, 5]} caption={t('apps.demos.coupons.caption')}>
      {(step, beat) => (
        <>
          {step === 'create' && (
            <div className="mx-auto max-w-sm px-3 pt-3">
              <div className="relative">
                <Stamp when={beat >= 1} tilt={-2} className="w-full align-top">
                  <Ticket typing={beat >= 2} off={off} note={`${t('apps.demos.coupons.maxDiscount')} ${rs(500)}`} />
                </Stamp>
                <Stamp when={beat >= 4} tilt={14} className="absolute -top-3 right-0">
                  <span className="grid h-14 w-14 place-items-center rounded-full border-2 border-dashed ecom-accent-border bg-surface-elevated font-display text-sm font-black org-burgundy-text">15%</span>
                </Stamp>
              </div>
              <Show when={beat >= 3} className="mt-4 grid grid-cols-2 gap-2">
                <Cell label={t('apps.demos.coupons.code')}>{CODE}</Cell>
                <Cell label={t('apps.demos.coupons.type')}>{off}</Cell>
              </Show>
            </div>
          )}

          {step === 'rules' && (
            <>
              <Head title={t('apps.demos.coupons.stepRules')} right={<Chip tone="rose">{CODE}</Chip>} />
              <div className="mx-auto max-w-md space-y-2">
                {rules.map((r, i) => (
                  <Show key={r.label} when={beat > i} x={-20} y={0}>
                    <Row lead={<Tick on={beat > i} />} title={r.value} sub={r.label} />
                  </Show>
                ))}
              </div>
            </>
          )}

          {step === 'live' && (
            <div className="mx-auto max-w-sm">
              <Show when={beat >= 1} y={-30} className="flex items-center justify-between gap-2 rounded-2xl org-burgundy-bg px-4 py-3">
                <span className="min-w-0 truncate text-sm font-bold" title={`${CODE} · ${off}`}>{CODE} · {off}</span>
                <span className="inline-flex max-w-[45%] shrink-0 items-center gap-2 text-xs font-semibold"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: 'var(--org-gold)' }} /><span className="truncate">{t('apps.demos.coupons.live')}</span></span>
              </Show>
              <p className="mt-2 text-xs text-foreground-secondary">{t('apps.demos.coupons.liveCopy')}</p>
              <div className="mt-3 space-y-2 rounded-3xl org-sand p-4 text-sm">
                <p className="flex justify-between gap-3"><span className="min-w-0 truncate text-foreground-secondary">{t('apps.demos.coupons.cartTotal')}</span><span className="shrink-0 tabular-nums">{rs(CART)}</span></p>
                <Show when={beat >= 2} x={24} y={0}>
                  <p className="flex justify-between gap-3 font-semibold org-sage-text"><span className="min-w-0 truncate">{t('apps.demos.coupons.applied', { code: CODE })}</span><span className="shrink-0 tabular-nums">−{rs(SAVED)}</span></p>
                </Show>
                <p className="flex items-baseline justify-between gap-3 border-t border-border-secondary pt-2">
                  <span className="min-w-0 truncate font-semibold">{t('apps.words.total')}</span>
                  <CountUp value={beat >= 3 ? CART - SAVED : CART} format="inr" duration={0.7} className="shrink-0 font-display text-2xl font-black ecom-accent-text" />
                </p>
              </div>
              <div className="mt-3 text-center">
                <Press icon={Radio} label={t('apps.demos.coupons.publishCode', { code: CODE })} done={beat >= 4} doneLabel={t('apps.demos.coupons.showing')} />
              </div>
            </div>
          )}

          {step === 'stats' && (
            <>
              <Head title={t('apps.demos.coupons.codeDays', { code: CODE, count: 7 })} />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
                <Figure label={t('apps.demos.coupons.redeemed')} value={beat >= 1 ? 86 : 0} accent />
                <Figure label={t('apps.demos.coupons.avgDiscount')} value={beat >= 1 ? 342 : 0} format="inr" />
                <Figure label={t('apps.words.orders')} value={beat >= 1 ? 140000 : 0} format="inr" className="col-span-2 sm:col-span-1" />
              </div>
              <div className="my-3">
                <div className="mb-1 flex justify-between gap-3 text-xs text-foreground-muted"><span className="min-w-0 truncate">{t('apps.demos.coupons.used', { used: 86, cap: 200 })}</span><span className="shrink-0">43%</span></div>
                <Bar pct={beat >= 2 ? 43 : 0} />
              </div>
              <div className="space-y-2">
                <Show when={beat >= 3}><Row title="#1051 · Nisha Rao" sub={CODE} right={<Chip tone="ok">−{rs(375)}</Chip>} /></Show>
                <Show when={beat >= 4}><Row title="#1049 · Dev Patel" sub={CODE} right={<Chip tone="ok">−{rs(500)}</Chip>} /></Show>
              </div>
            </>
          )}
        </>
      )}
    </Film>
  )
}
