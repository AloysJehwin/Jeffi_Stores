'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Users, PenLine, Send, BarChart3 } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Field, Done, Tag, Stat, Table, rs, type DemoStep } from './kit'

export default function CampaignsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const until = sampleDate(10, 31)
  const STEPS: DemoStep[] = [
    { id: 'audience', label: t('apps.demos.campaigns.stepAudience'), icon: Users },
    { id: 'compose', label: t('apps.demos.campaigns.stepCompose'), icon: PenLine },
    { id: 'send', label: t('apps.words.send'), icon: Send },
    { id: 'results', label: t('apps.demos.campaigns.stepResults'), icon: BarChart3 },
  ]
  const s = useSteps(STEPS)
  const [sent, setSent] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.campaigns.caption')}>
      {s.step === 'audience' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.words.segment')} value={t('apps.demos.campaigns.segmentRule')} hint={t('apps.demos.campaigns.people', { count: 412 })} /><Field label={t('apps.words.channels')} value={`${t('apps.words.email')} + WhatsApp`} /><Field label={t('apps.demos.campaigns.exclude')} value={t('apps.demos.campaigns.excludeRule')} /></div>}
      {s.step === 'compose' && <div className="h-full max-w-xl space-y-3"><Field label={t('apps.demos.campaigns.subject')} value={t('apps.demos.campaigns.subjectLine', { tag: '{{first_name}}' })} /><Field label={t('apps.demos.campaigns.preview')} value={t('apps.demos.campaigns.previewText', { code: 'FESTIVE15', date: until })} /><div className="rounded-2xl org-peach p-4 text-sm">{t('apps.demos.campaigns.body', { name: 'Alex', code: 'FESTIVE15', date: until })}</div></div>}
      {s.step === 'send' && <Done icon={Send} title={t('apps.demos.campaigns.sendTo', { count: 412 })} copy={t('apps.demos.campaigns.sendCopy')} done={sent} onAction={() => setSent(true)} actionLabel={t('apps.demos.campaigns.scheduleSend')} doneLabel={t('apps.words.scheduled')} action={<Tag tone="ok">{t('apps.demos.campaigns.tomorrowAt', { time: '10:00' })}</Tag>} />}
      {s.step === 'results' && <div className="h-full flex flex-col gap-4"><div className="grid grid-cols-2 sm:grid-cols-4 gap-3"><Stat label={t('apps.words.delivered')} value="98%" /><Stat label={t('apps.demos.campaigns.opened')} value="46%" tone="accent" /><Stat label={t('apps.demos.campaigns.clicked')} value="12%" /><Stat label={t('apps.words.orders')} value={rs(38400)} /></div><Table cols={[t('apps.words.order'), t('apps.words.customer'), t('apps.demos.campaigns.channel'), t('apps.demos.campaigns.value')]} rows={[['#1057', 'Nisha R.', t('apps.words.email'), rs(2499)], ['#1056', 'Dev P.', 'WhatsApp', rs(1198)]]} /></div>}
    </AppDemoShell>
  )
}
