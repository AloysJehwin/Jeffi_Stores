'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Wallet, Hourglass, LineChart, Download } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Table, Tag, Stat, Done, rs, type DemoStep } from './kit'

export default function FinancialDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const october = sampleDate(10, 1, { month: 'long' })
  const STEPS: DemoStep[] = [
    { id: 'recv', label: t('apps.demos.financial.stepReceivables'), icon: Wallet },
    { id: 'ageing', label: t('apps.demos.financial.stepAgeing'), icon: Hourglass },
    { id: 'pl', label: t('apps.demos.financial.stepPl'), icon: LineChart },
    { id: 'export', label: t('apps.demos.financial.stepExport'), icon: Download },
  ]
  const s = useSteps(STEPS)
  const [exp, setExp] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.financial.caption')}>
      {s.step === 'recv' && <Table cols={[t('apps.words.customer'), t('apps.words.invoice'), t('apps.demos.financial.due'), t('apps.words.amount'), t('apps.words.status')]} rows={[['Meridian Cafés', 'INV-0177', sampleDate(10, 28), rs(46816), <Tag key="t" tone="warn">{t('apps.demos.financial.dueIn', { count: 16 })}</Tag>], ['Blue Door Studio', 'INV-0171', sampleDate(10, 2), rs(12400), <Tag key="t" tone="bad">{t('apps.demos.financial.overdue', { count: 10 })}</Tag>]]} />}
      {s.step === 'ageing' && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3"><Stat label={t('apps.demos.financial.current')} value={rs(46816)} /><Stat label={t('apps.demos.financial.days1to30')} value={rs(12400)} tone="accent" /><Stat label="31–60" value={rs(0)} /><Stat label="60+" value={rs(0)} /></div>}
      {s.step === 'pl' && <Table cols={[october, t('apps.words.amount')]} rows={[[t('apps.demos.financial.sales'), rs(184200)], [t('apps.demos.financial.cogs'), '−' + rs(91300)], [t('apps.demos.financial.fees'), '−' + rs(4120)], [t('apps.demos.financial.shipping'), '−' + rs(8900)], [<b key="n">{t('apps.demos.financial.net')}</b>, <b key="v">{rs(79880)}</b>]]} />}
      {s.step === 'export' && <Done icon={Download} title={t('apps.demos.financial.exportTitle')} copy={t('apps.demos.financial.exportCopy')} done={exp} onAction={() => setExp(true)} actionLabel={t('apps.demos.financial.exportMonth', { month: october })} doneLabel={t('apps.words.exported')} action={<Tag tone="ok">october-2024.xlsx</Tag>} />}
    </AppDemoShell>
  )
}
