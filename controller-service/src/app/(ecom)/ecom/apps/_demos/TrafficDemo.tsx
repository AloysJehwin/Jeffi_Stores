'use client'

import { useTranslations } from 'next-intl'
import { Users, Globe, FileText, Target } from 'lucide-react'
import { AppDemoShell, useSteps, Table, Stat, Progress, type DemoStep } from './kit'

export default function TrafficDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'visitors', label: t('apps.demos.traffic.stepVisitors'), icon: Users },
    { id: 'sources', label: t('apps.demos.traffic.stepSources'), icon: Globe },
    { id: 'pages', label: t('apps.demos.traffic.stepPages'), icon: FileText },
    { id: 'conv', label: t('apps.demos.traffic.stepConversions'), icon: Target },
  ]
  const sources: [string, number][] = [['Instagram', 42], ['Google', 31], [t('apps.demos.traffic.direct'), 18], ['WhatsApp', 9]]
  const funnel: [string, number][] = [[t('apps.demos.traffic.visited'), 100], [t('apps.demos.traffic.viewedProduct'), 61], [t('apps.demos.traffic.addedToCart'), 14], [t('apps.words.paid'), 3.2]]
  const s = useSteps(STEPS)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.traffic.caption')}>
      {s.step === 'visitors' && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3"><Stat label={t('apps.words.today')} value="1,284" tone="accent" /><Stat label={t('apps.words.days', { count: 7 })} value="8,910" /><Stat label={t('apps.demos.traffic.mobile')} value="71%" /><Stat label={t('apps.demos.traffic.bounce')} value="34%" /></div>}
      {s.step === 'sources' && <div className="h-full max-w-md space-y-4">{sources.map(([n, v]) => <div key={n}><div className="flex justify-between text-sm mb-1"><span>{n}</span><span className="text-foreground-muted">{v}%</span></div><Progress value={v} /></div>)}</div>}
      {s.step === 'pages' && <Table cols={[t('apps.demos.traffic.page'), t('apps.demos.traffic.views'), t('apps.demos.traffic.avgTime')]} rows={[['/products/wireless-headphones', '2,104', '1:48'], ['/', '1,870', '0:52'], ['/collections/audio', '934', '1:12']]} />}
      {s.step === 'conv' && <div className="h-full max-w-md space-y-4">{funnel.map(([n, v]) => <div key={n}><div className="flex justify-between text-sm mb-1"><span>{n}</span><span className="text-foreground-muted">{v}%</span></div><Progress value={v} /></div>)}</div>}
    </AppDemoShell>
  )
}
