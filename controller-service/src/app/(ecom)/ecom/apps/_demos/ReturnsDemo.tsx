'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Undo2, ThumbsUp, PackageCheck, Wallet } from 'lucide-react'
import { AppDemoShell, useSteps, Done, Tag, Field, rs, type DemoStep } from './kit'

export default function ReturnsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'request', label: t('apps.demos.returns.stepRequest'), icon: Undo2 },
    { id: 'approve', label: t('apps.words.approve'), icon: ThumbsUp },
    { id: 'receive', label: t('apps.demos.returns.stepReceive'), icon: PackageCheck },
    { id: 'refund', label: t('apps.demos.returns.stepRefund'), icon: Wallet },
  ]
  const s = useSteps(STEPS)
  const [st, setSt] = useState(0)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.returns.caption')}>
      {s.step === 'request' && (
        <div className="h-full max-w-md space-y-3">
          <Field label={t('apps.words.order')} value="#1041 · Rahul K." /><Field label={t('apps.words.item')} value="Wireless Headphones · Black" /><Field label={t('apps.words.reason')} value={t('apps.demos.returns.wrongColour')} /><Field label={t('apps.words.status')} value={<Tag tone="warn">{t('apps.words.pendingApproval')}</Tag>} />
        </div>
      )}
      {s.step === 'approve' && <Done icon={ThumbsUp} title={t('apps.demos.returns.approveTitle')} copy={t('apps.demos.returns.approveCopy')} done={st >= 1} onAction={() => setSt(1)} actionLabel={t('apps.words.approve')} doneLabel={t('apps.words.approved')} action={<Tag tone="ok">{t('apps.demos.returns.reverseBooked')}</Tag>} />}
      {s.step === 'receive' && <Done icon={PackageCheck} title={t('apps.demos.returns.receiveTitle')} copy={t('apps.demos.returns.receiveCopy')} done={st >= 2} onAction={() => setSt(2)} actionLabel={t('apps.demos.returns.markReceived')} doneLabel={t('apps.demos.returns.restocked')} action={<Tag tone="ok">+1 NS-HD-01-BLK</Tag>} />}
      {s.step === 'refund' && <Done icon={Wallet} title={t('apps.demos.returns.refundTitle', { amount: rs(3199) })} copy={t('apps.demos.returns.refundCopy')} done={st >= 3} onAction={() => setSt(3)} actionLabel={t('apps.demos.returns.issueRefund')} doneLabel={t('apps.demos.returns.refunded')} action={<Tag tone="ok">{t('apps.demos.returns.ledgerPosted')}</Tag>} />}
    </AppDemoShell>
  )
}
