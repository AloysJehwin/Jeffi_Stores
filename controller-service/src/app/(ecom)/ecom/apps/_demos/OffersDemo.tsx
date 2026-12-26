'use client'

import { useTranslations } from 'next-intl'
import { BadgePercent, MousePointerClick, CalendarClock, Store } from 'lucide-react'
import clsx from 'clsx'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, useSampleDate, type DemoStep } from './kit'
import { Art, Cell, Chip, Film, Head, Press, Row, Show, Stamp, Status, Tile, Typed, useSample } from './motion-a'

const ITEMS = [
  { item: 'throw', price: 2199 },
  { item: 'rug', price: 3499 },
  { item: 'napkins', price: 499 },
] as const
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)
const sale = (price: number) => Math.round(price * 0.8)

export default function OffersDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.offers.stepCreate'), icon: BadgePercent },
    { id: 'pick', label: t('apps.demos.offers.stepPick'), icon: MousePointerClick },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'live', label: t('apps.demos.offers.stepLive'), icon: Store },
  ]
  const badge = t('apps.demos.offers.badge')
  const range = t('apps.demos.offers.dateRange', { from: '12', to: '31', month: sampleDate(10, 12, { month: 'short' }) })
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={step => (step === 'live' ? 'novastore.jeffistores.in' : t('apps.demos.offers.caption'))}>
      {(step, beat) => (
        <>
          {step === 'create' && (
            <div className="mx-auto max-w-sm">
              <div className="relative rounded-[2rem] org-band-burgundy p-6">
                <p className="text-[11px] uppercase tracking-widest">{t('apps.demos.offers.offer')}</p>
                <p className="mt-1 min-h-8 font-display text-2xl font-black"><Typed text={t('apps.demos.offers.offerName')} run={beat >= 1} ms={45} /></p>
                <Stamp when={beat >= 2} className="mt-3">
                  <span className="block break-words font-display text-4xl font-black" style={{ color: 'var(--org-gold)' }}>{t('apps.words.pctOff', { pct: '20%' })}</span>
                </Stamp>
              </div>
              <Show when={beat >= 3} className="mt-3 grid grid-cols-2 gap-2">
                <Cell label={t('apps.words.discount')}>20%</Cell>
                <Cell label={t('apps.demos.offers.badgeText')}>{badge}</Cell>
              </Show>
              <Show when={beat >= 4} className="mt-3 text-center">
                <Stamp when={beat >= 4}><Chip tone="bad">{badge}</Chip></Stamp>
              </Show>
            </div>
          )}

          {step === 'pick' && (
            <>
              <Head title={t('apps.demos.offers.productsInOffer')} right={<Chip tone="rose">{t('apps.demos.offers.productCount', { count: Math.min(beat, 3) })}</Chip>} />
              <div className="space-y-2">
                {ITEMS.map((i, n) => {
                  const on = beat > n
                  return (
                    <Row key={i.item} lead={<Tile kind={i.item} />} title={item(i.item)} sub={rs(i.price)} right={<Status tone={on ? 'bad' : 'neutral'} label={on ? t('apps.demos.offers.inOffer') : t('apps.demos.offers.add')} />} />
                  )
                })}
              </div>
            </>
          )}

          {step === 'schedule' && (
            <div className="mx-auto max-w-sm text-center">
              <h3 className="font-display text-2xl font-black text-foreground">{range}</h3>
              <div aria-hidden className="mt-3 grid grid-cols-7 gap-1 rounded-3xl org-sand p-3 text-[11px] tabular-nums">
                {DAYS.map(d => (
                  <span key={d} className={clsx('grid h-6 place-items-center rounded-lg transition-colors duration-500', d >= 12 && d < 12 + beat * 7 ? 'org-burgundy-bg font-bold' : 'bg-surface-elevated text-foreground-muted')}>
                    {d}
                  </span>
                ))}
              </div>
              <p className="mt-3 text-xs text-foreground-secondary">{t('apps.demos.offers.scheduleCopy')}</p>
              <div className="mt-3"><Press icon={CalendarClock} label={t('apps.demos.offers.publishOffer')} done={beat >= 4} doneLabel={t('apps.words.scheduled')} /></div>
            </div>
          )}

          {step === 'live' && (
            <div className="grid grid-cols-3 gap-2 pt-1 sm:gap-3">
              {ITEMS.map((i, n) => (
                <Show key={i.item} when={beat > n} y={20} className="relative min-w-0 rounded-2xl org-sand p-2 sm:p-3">
                  <div className="grid aspect-square place-items-center rounded-xl org-rose"><Art kind={i.item} className="h-3/4 w-3/4" /></div>
                  <Stamp when={beat > n + 1} className="absolute -top-1 start-0">
                    <span className="block rounded-full org-burgundy-bg px-2 py-0.5 text-[10px] font-bold leading-tight sm:text-xs">−20%</span>
                  </Stamp>
                  <p className="mt-2 line-clamp-2 min-h-8 break-words text-xs font-medium leading-snug text-foreground">{item(i.item)}</p>
                  <CountUp value={beat > n + 1 ? sale(i.price) : i.price} format="inr" duration={0.6} className="block text-sm font-bold ecom-accent-text" />
                  <s className="text-[11px] text-foreground-muted">{rs(i.price)}</s>
                </Show>
              ))}
              <Show when={beat >= 4} className="col-span-3 mt-2 text-center"><Chip tone="warn">{badge}</Chip></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
