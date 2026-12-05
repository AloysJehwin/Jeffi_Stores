'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Landmark, ShieldCheck, CalendarClock, Banknote } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Field, Done, Table, Tag, rs, type DemoStep } from './kit'

export default function PayoutsDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'bank', label: t('apps.demos.payouts.stepBank'), icon: Landmark },
    { id: 'verify', label: t('apps.demos.payouts.stepVerify'), icon: ShieldCheck },
    { id: 'schedule', label: t('apps.words.schedule'), icon: CalendarClock },
    { id: 'paid', label: t('apps.demos.payouts.stepPaid'), icon: Banknote },
  ]
  const s = useSteps(STEPS)
  const [v, setV] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.payouts.caption')}>
      {s.step === 'bank' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.demos.payouts.accountHolder')} value="Nova Retail LLP" /><Field label={t('apps.demos.payouts.accountNumber')} value="•••• •••• 4421" /><Field label="IFSC" value="HDFC0001234" /></div>}
      {s.step === 'verify' && <Done icon={ShieldCheck} title={t('apps.demos.payouts.pennyTitle')} copy={t('apps.demos.payouts.pennyCopy', { amount: rs(1) })} done={v} onAction={() => setV(true)} actionLabel={t('apps.demos.payouts.verifyAccount')} doneLabel={t('apps.words.verified')} action={<Tag tone="ok">{t('apps.demos.payouts.nameMatched', { name: 'NOVA RETAIL LLP' })}</Tag>} />}
      {s.step === 'schedule' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.demos.payouts.cycle')} value={t('apps.demos.payouts.daily')} /><Field label={t('apps.demos.payouts.minimum')} value={rs(500)} /><Field label={t('apps.demos.payouts.codRemittance')} value={t('apps.demos.payouts.weeklyFridays')} /></div>}
      {s.step === 'paid' && <Table cols={[t('apps.demos.payouts.date'), t('apps.words.amount'), t('apps.demos.payouts.reference'), t('apps.words.status')]} rows={[[sampleDate(10, 12), rs(9310), 'UTR 4123…', <Tag key="t" tone="ok">{t('apps.words.paid')}</Tag>], [sampleDate(10, 11), rs(6480), 'UTR 4098…', <Tag key="t" tone="ok">{t('apps.words.paid')}</Tag>], [sampleDate(10, 13), rs(2450), '—', <Tag key="t" tone="warn">{t('apps.words.scheduled')}</Tag>]]} />}
    </AppDemoShell>
  )
}
