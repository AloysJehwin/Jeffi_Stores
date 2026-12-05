'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { BadgePercent, MousePointerClick, CalendarClock, Store } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Field, Panel, Btn, Tag, Done, rs, type DemoStep } from './kit'

const ITEMS = ['Linen throw', 'Jute rug', 'Cotton napkins']

export default function OffersDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.offers.stepCreate'), icon: BadgePercent },
    { id: 'pick', label: t('apps.demos.offers.stepPick'), icon: MousePointerClick },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'live', label: t('apps.demos.offers.stepLive'), icon: Store },
  ]
  const s = useSteps(STEPS)
  const [picked, setPicked] = useState<string[]>([ITEMS[0]])
  const [live, setLive] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={s.step === 'live' ? 'novastore.jeffistores.in' : t('apps.demos.offers.caption')}>
      {s.step === 'create' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.demos.offers.offer')} value={t('apps.demos.offers.offerName')} /><Field label={t('apps.words.discount')} value={t('apps.words.pctOff', { pct: '20%' })} /><Field label={t('apps.demos.offers.badgeText')} value={t('apps.demos.offers.badge')} /></div>}
      {s.step === 'pick' && <Panel title={t('apps.demos.offers.productsInOffer')}><ul className="space-y-2">{ITEMS.map(p => { const on = picked.includes(p); return <li key={p} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-elevated px-3 py-3 sm:px-4"><span className="min-w-0 text-sm font-medium">{p}</span><Btn tone={on ? 'sand' : 'solid'} onClick={() => setPicked(a => on ? a.filter(x => x !== p) : [...a, p])}>{on ? t('apps.demos.offers.inOffer') : t('apps.demos.offers.add')}</Btn></li> })}</ul></Panel>}
      {s.step === 'schedule' && <Done icon={CalendarClock} title={t('apps.demos.offers.dateRange', { from: '12', to: '31', month: sampleDate(10, 12, { month: 'short' }) })} copy={t('apps.demos.offers.scheduleCopy')} done={live} onAction={() => setLive(true)} actionLabel={t('apps.demos.offers.publishOffer')} doneLabel={t('apps.words.scheduled')} action={<Tag tone="ok">{t('apps.demos.offers.productCount', { count: picked.length })}</Tag>} />}
      {s.step === 'live' && <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{picked.map(p => <div key={p} className="rounded-2xl org-sand p-3 relative"><Tag tone="warn">{t('apps.demos.offers.badge')}</Tag><div className="aspect-square rounded-xl org-peach my-2" /><p className="text-xs font-medium truncate">{p}</p><p className="text-xs"><b>{rs(959)}</b> <s className="opacity-60">{rs(1199)}</s></p></div>)}</div>}
    </AppDemoShell>
  )
}
