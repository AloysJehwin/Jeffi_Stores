'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { UserPlus, Shield, KeyRound, Activity } from 'lucide-react'
import { AppDemoShell, useSteps, Field, Done, Tag, Table, type DemoStep } from './kit'

export default function TeamDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'invite', label: t('apps.demos.team.stepInvite'), icon: UserPlus },
    { id: 'roles', label: t('apps.demos.team.stepRoles'), icon: Shield },
    { id: 'scopes', label: t('apps.demos.team.stepScopes'), icon: KeyRound },
    { id: 'activity', label: t('apps.demos.team.stepActivity'), icon: Activity },
  ]
  const s = useSteps(STEPS)
  const [sent, setSent] = useState(false)
  const active = t('apps.demos.team.active')
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.team.caption')}>
      {s.step === 'invite' && <Done icon={UserPlus} title={t('apps.demos.team.inviteTitle', { email: 'priya@novashop.in' })} copy={t('apps.demos.team.inviteCopy')} done={sent} onAction={() => setSent(true)} actionLabel={t('apps.demos.team.sendInvite')} doneLabel={t('apps.demos.team.invited')} action={<Tag tone="warn">{t('apps.words.pending')}</Tag>} />}
      {s.step === 'roles' && <Table cols={[t('apps.demos.team.member'), t('apps.demos.team.role'), t('apps.words.status')]} rows={[[t('apps.words.you'), <Tag key="t" tone="ok">{t('apps.demos.team.owner')}</Tag>, active], ['Priya S.', <Tag key="t" tone="neutral">{t('apps.demos.team.operations')}</Tag>, sent ? t('apps.demos.team.invited') : '—'], ['Dev P.', <Tag key="t" tone="neutral">{t('apps.demos.team.support')}</Tag>, active]]} />}
      {s.step === 'scopes' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.demos.team.opsCan')} value="orders:write · inventory:write · shipments:write" /><Field label={t('apps.demos.team.opsCannot')} value="billing · payouts · team" /><Field label={t('apps.demos.team.supportCan')} value="orders:read · customers:read · returns:write" /></div>}
      {s.step === 'activity' && <Table cols={[t('apps.words.when'), t('apps.demos.team.who'), t('apps.demos.team.action')]} rows={[['10:12', 'Priya S.', t('apps.demos.team.confirmedOrder', { id: '#1043' })], ['09:48', 'Dev P.', t('apps.demos.team.approvedReturn', { id: 'RT-07' })], [t('apps.demos.team.yesterday'), t('apps.words.you'), t('apps.demos.team.changedPlan', { plan: 'Pro' })]]} />}
    </AppDemoShell>
  )
}
