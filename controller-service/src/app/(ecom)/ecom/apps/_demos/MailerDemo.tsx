'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { LayoutTemplate, ListChecks, CalendarClock, FileBarChart } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Field, Done, Tag, Stat, type DemoStep } from './kit'

export default function MailerDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const friday = `${sampleDate(10, 11, { weekday: 'short' })} 09:00`
  const STEPS: DemoStep[] = [
    { id: 'template', label: t('apps.demos.mailer.stepTemplate'), icon: LayoutTemplate },
    { id: 'list', label: t('apps.demos.mailer.stepList'), icon: ListChecks },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'report', label: t('apps.demos.mailer.stepReport'), icon: FileBarChart },
  ]
  const s = useSteps(STEPS)
  const [sch, setSch] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.mailer.caption')}>
      {s.step === 'template' && <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{[t('apps.demos.mailer.newsletter'), t('apps.demos.mailer.launch'), t('apps.demos.mailer.winBack')].map((name, i) => <div key={name} className={`rounded-2xl p-4 h-24 sm:h-40 flex flex-col justify-end ${i === 0 ? 'org-peach' : 'org-sand'}`}><span className="font-display font-black">{name}</span>{i === 0 && <Tag tone="warn">{t('apps.words.selected')}</Tag>}</div>)}</div>}
      {s.step === 'list' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.demos.mailer.list')} value={t('apps.demos.mailer.allCustomers')} hint="1,208" /><Field label={t('apps.demos.mailer.minus')} value={t('apps.demos.mailer.unsubscribed')} hint="−41" /><Field label={t('apps.demos.mailer.sendingTo')} value={<b>1,167</b>} /></div>}
      {s.step === 'schedule' && <Done icon={CalendarClock} title={t('apps.demos.mailer.newsletterTitle', { month: sampleDate(10, 1, { month: 'long' }) })} copy={t('apps.demos.mailer.scheduleCopy')} done={sch} onAction={() => setSch(true)} actionLabel={t('apps.demos.mailer.scheduleFor', { when: friday })} doneLabel={t('apps.words.scheduled')} action={<Tag tone="ok">{`${friday} IST`}</Tag>} />}
      {s.step === 'report' && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3"><Stat label={t('apps.words.sent')} value="1,167" /><Stat label={t('apps.demos.mailer.opened')} value="41%" tone="accent" /><Stat label={t('apps.demos.mailer.clicked')} value="9%" /><Stat label={t('apps.demos.mailer.unsubscribed')} value="0.3%" /></div>}
    </AppDemoShell>
  )
}
