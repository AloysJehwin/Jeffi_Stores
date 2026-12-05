'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { MessageSquare, ListTree, Play, CheckCircle2 } from 'lucide-react'
import { AppDemoShell, useSteps, Done, Tag, type DemoStep } from './kit'

export default function AgentDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'ask', label: t('apps.demos.agent.stepAsk'), icon: MessageSquare },
    { id: 'plan', label: t('apps.demos.agent.stepPlan'), icon: ListTree },
    { id: 'run', label: t('apps.demos.agent.stepExecute'), icon: Play },
    { id: 'result', label: t('apps.demos.agent.stepResult'), icon: CheckCircle2 },
  ]
  const plan = [t('apps.demos.agent.planFind'), t('apps.demos.agent.planGroup'), t('apps.demos.agent.planDraft'), t('apps.demos.agent.planApprove')]
  const s = useSteps(STEPS)
  const [ran, setRan] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.agent.caption')}>
      {s.step === 'ask' && <div className="h-full max-w-lg space-y-3 text-sm"><div className="rounded-2xl org-peach ml-8 sm:ml-16 px-4 py-3">{t('apps.demos.agent.request')}</div><div className="rounded-2xl org-sand mr-8 sm:mr-16 px-4 py-3">{t('apps.demos.agent.answer')}</div></div>}
      {s.step === 'plan' && <ol className="h-full max-w-md space-y-2">{plan.map((p, i) => <li key={p} className="flex items-center gap-3 rounded-2xl bg-surface-elevated px-4 py-3 text-sm"><span className="org-sage org-sage-text shrink-0 grid place-items-center w-7 h-7 rounded-full text-xs font-bold">{i + 1}</span>{p}</li>)}</ol>}
      {s.step === 'run' && <Done icon={Play} title={t('apps.demos.agent.runTitle')} copy={t('apps.demos.agent.runCopy')} done={ran} onAction={() => setRan(true)} actionLabel={t('apps.demos.agent.run')} doneLabel={t('apps.demos.agent.drafted', { count: 2 })} action={<Tag tone="ok">Kiln & Co. · Loom Works</Tag>} />}
      {s.step === 'result' && <div className="h-full max-w-md space-y-3">{[['PO-0032 · Kiln & Co.', '24 × Clay mug set'], ['PO-0033 · Loom Works', '12 × Linen throw']].map(([a, b]) => <div key={a} className="flex items-center justify-between gap-3 rounded-2xl org-sand px-4 py-3 text-sm"><span><b>{a}</b><br /><span className="text-foreground-secondary">{b}</span></span><Tag tone="warn">{t('apps.demos.agent.awaiting')}</Tag></div>)}</div>}
    </AppDemoShell>
  )
}
