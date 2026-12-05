'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Building2, ShieldCheck, Tags, ShoppingBag } from 'lucide-react'
import { AppDemoShell, useSteps, Field, Done, Tag, Table, rs, type DemoStep } from './kit'

export default function BusinessDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'apply', label: t('apps.demos.business.stepApply'), icon: Building2 },
    { id: 'approve', label: t('apps.words.approve'), icon: ShieldCheck },
    { id: 'pricing', label: t('apps.demos.business.stepPricing'), icon: Tags },
    { id: 'order', label: t('apps.demos.business.stepOrder'), icon: ShoppingBag },
  ]
  const s = useSteps(STEPS)
  const [ok, setOk] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={s.step === 'apply' ? 'novastore.business' : t('apps.demos.business.caption')}>
      {s.step === 'apply' && <div className="h-full max-w-md space-y-3"><Field label={t('apps.demos.business.business')} value="Meridian Cafés Pvt Ltd" /><Field label="GSTIN" value="33AADCM4321K1ZP" /><Field label={t('apps.words.contact')} value="procurement@meridian.cafe" /><Field label={t('apps.words.status')} value={<Tag tone="warn">{t('apps.words.pendingApproval')}</Tag>} /></div>}
      {s.step === 'approve' && <Done icon={ShieldCheck} title={t('apps.demos.business.approveTitle', { name: 'Meridian Cafés' })} copy={t('apps.demos.business.approveCopy')} done={ok} onAction={() => setOk(true)} actionLabel={t('apps.words.approve')} doneLabel={t('apps.words.approved')} action={<Tag tone="ok">{t('apps.demos.business.welcomeSent')}</Tag>} />}
      {s.step === 'pricing' && <Table cols={[t('apps.words.product'), t('apps.demos.business.retail'), t('apps.demos.business.wholesale'), 'MOQ']} rows={[['Clay mug set', rs(899), rs(760), 20], ['Stoneware plate', rs(249), rs(190), 50]]} />}
      {s.step === 'order' && <Table cols={[t('apps.words.order'), t('apps.words.buyer'), t('apps.demos.business.lines'), t('apps.words.total'), t('apps.words.invoice')]} rows={[['#1060', 'Meridian Cafés', 2, rs(46816), <Tag key="t" tone="ok">{t('apps.demos.business.b2bInvoice')}</Tag>]]} />}
    </AppDemoShell>
  )
}
