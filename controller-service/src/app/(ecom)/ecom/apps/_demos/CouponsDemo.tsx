'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { TicketPercent, SlidersHorizontal, Radio, BarChart3 } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Field, Panel, Tag, Stat, Done, Progress, Table, rs, type DemoStep } from './kit'

export default function CouponsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.coupons.stepCreate'), icon: TicketPercent },
    { id: 'rules', label: t('apps.demos.coupons.stepRules'), icon: SlidersHorizontal },
    { id: 'live', label: t('apps.demos.coupons.stepLive'), icon: Radio },
    { id: 'stats', label: t('apps.demos.coupons.stepStats'), icon: BarChart3 },
  ]
  const s = useSteps(STEPS)
  const [live, setLive] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.coupons.caption')}>
      {s.step === 'create' && (
        <div className="h-full max-w-md grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          <div className="sm:col-span-2"><Field label={t('apps.demos.coupons.code')} value="FESTIVE15" /></div>
          <Field label={t('apps.demos.coupons.type')} value={t('apps.words.pctOff', { pct: '15%' })} /><Field label={t('apps.demos.coupons.maxDiscount')} value={rs(500)} />
        </div>
      )}
      {s.step === 'rules' && (
        <div className="h-full max-w-md grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          <Field label={t('apps.demos.coupons.minCart')} value={rs(999)} /><Field label={t('apps.demos.coupons.usageCap')} value="200" />
          <Field label={t('apps.demos.coupons.perCustomer')} value="1" /><Field label={t('apps.demos.coupons.valid')} value={t('apps.words.dayRange', { from: '12', to: '31', month: sampleDate(10, 12, { month: 'short' }) })} />
          <div className="sm:col-span-2"><Field label={t('apps.demos.coupons.appliesTo')} value="Textiles · Lighting" /></div>
        </div>
      )}
      {s.step === 'live' && (
        <Done icon={Radio} title={t('apps.demos.coupons.publishCode', { code: 'FESTIVE15' })} copy={t('apps.demos.coupons.liveCopy')} done={live} onAction={() => setLive(true)} actionLabel={t('apps.demos.coupons.stepLive')} doneLabel={t('apps.demos.coupons.live')} action={<Tag tone="ok">{t('apps.demos.coupons.showing')}</Tag>} />
      )}
      {s.step === 'stats' && (
        <Panel title={t('apps.demos.coupons.codeDays', { code: 'FESTIVE15', count: 7 })}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1"><Stat label={t('apps.demos.coupons.redeemed')} value={86} tone="accent" /><Stat label={t('apps.words.orders')} value={rs(1.4e5)} /><Stat label={t('apps.demos.coupons.avgDiscount')} value={rs(342)} /></div>
            <div><div className="flex justify-between text-xs text-foreground-muted mb-1"><span>{t('apps.demos.coupons.used', { used: 86, cap: 200 })}</span><span>43%</span></div><Progress value={43} /></div>
            <Table cols={[t('apps.words.order'), t('apps.words.customer'), t('apps.words.discount')]} rows={[['#1051', 'Nisha R.', rs(375)], ['#1049', 'Dev P.', rs(500)]]} />
          </div>
        </Panel>
      )}
    </AppDemoShell>
  )
}
