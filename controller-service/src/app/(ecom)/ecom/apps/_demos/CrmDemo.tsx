'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { User, HeartPulse, Users, Zap } from 'lucide-react'
import { AppDemoShell, useSteps, Field, Done, Tag, Table, Stat, rs, type DemoStep } from './kit'

export default function CrmDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'customer', label: t('apps.words.customer'), icon: User },
    { id: 'health', label: t('apps.demos.crm.stepHealth'), icon: HeartPulse },
    { id: 'segment', label: t('apps.words.segment'), icon: Users },
    { id: 'action', label: t('apps.demos.crm.stepAction'), icon: Zap },
  ]
  const s = useSteps(STEPS)
  const [done, setDone] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.crm.caption')}>
      {s.step === 'customer' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.demos.crm.name')} value="Alex Morgan" /><Field label={t('apps.words.orders')} value={t('apps.demos.crm.ordersSummary', { orders: 6, count: 12 })} /><Field label={t('apps.demos.crm.lifetimeValue')} value={rs(14230)} /><Field label={t('apps.words.channels')} value={`${t('apps.words.email')} · WhatsApp`} /></div>}
      {s.step === 'health' && <div className="h-full flex flex-col gap-4"><div className="grid grid-cols-2 sm:grid-cols-3 gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1"><Stat label={t('apps.demos.crm.health')} value="82" tone="accent" /><Stat label={t('apps.demos.crm.recency')} value={t('apps.demos.crm.daysShort', { count: 12 })} /><Stat label={t('apps.demos.crm.frequency')} value="6" /></div><p className="text-sm text-foreground-secondary max-w-md">{t('apps.demos.crm.scoreNote')}</p></div>}
      {s.step === 'segment' && <Table cols={[t('apps.words.segment'), t('apps.demos.crm.customers'), t('apps.demos.crm.avgLtv'), t('apps.demos.crm.health')]} rows={[[t('apps.demos.crm.champions'), 48, rs(12800), <Tag key="t" tone="ok">{t('apps.demos.crm.high')}</Tag>], [t('apps.demos.crm.loyal'), 131, rs(6100), <Tag key="t" tone="ok">{t('apps.demos.crm.good')}</Tag>], [t('apps.demos.crm.atRisk'), 64, rs(3900), <Tag key="t" tone="warn">{t('apps.demos.crm.low')}</Tag>], [t('apps.demos.crm.lost'), 207, rs(1400), <Tag key="t" tone="bad">{t('apps.demos.crm.churned')}</Tag>]]} />}
      {s.step === 'action' && <Done icon={Zap} title={t('apps.demos.crm.winBackTitle', { count: 64 })} copy={t('apps.demos.crm.winBackCopy')} done={done} onAction={() => setDone(true)} actionLabel={t('apps.demos.crm.startJourney')} doneLabel={t('apps.demos.crm.journeyStarted')} action={<Tag tone="ok">{t('apps.demos.crm.enrolled', { count: 64 })}</Tag>} />}
    </AppDemoShell>
  )
}
