'use client'

import { useTranslations } from 'next-intl'
import { Layers, UserCheck, Eye } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Table, Tag, rs, type DemoStep } from './kit'

export default function B2bPricingDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const monthYear = (month: number) => sampleDate(month, 1, { month: 'short', year: 'numeric' })
  const STEPS: DemoStep[] = [
    { id: 'tiers', label: t('apps.demos.b2bPricing.stepTiers'), icon: Layers },
    { id: 'assign', label: t('apps.demos.b2bPricing.stepAssign'), icon: UserCheck },
    { id: 'buyer', label: t('apps.demos.b2bPricing.stepBuyer'), icon: Eye },
  ]
  const s = useSteps(STEPS)
  const retail = t('apps.demos.b2bPricing.retail')
  const wholesale = t('apps.demos.b2bPricing.wholesale')
  const distributor = t('apps.demos.b2bPricing.distributor')
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={s.step === 'buyer' ? 'novastore.business' : t('apps.demos.b2bPricing.caption')}>
      {s.step === 'tiers' && <Table cols={[t('apps.demos.b2bPricing.tier'), t('apps.words.discount'), 'MOQ', t('apps.demos.b2bPricing.buyers')]} rows={[[retail, '—', 1, '—'], [wholesale, '15%', 20, 6], [distributor, '28%', 100, 2]]} />}
      {s.step === 'assign' && <Table cols={[t('apps.words.buyer'), t('apps.demos.b2bPricing.tier'), t('apps.demos.b2bPricing.since')]} rows={[['Meridian Cafés', <Tag key="t" tone="warn">{wholesale}</Tag>, monthYear(10)], ['Blue Door Studio', <Tag key="t" tone="ok">{distributor}</Tag>, monthYear(8)]]} />}
      {s.step === 'buyer' && <div className="h-full grid place-items-center"><div className="w-full max-w-72 sm:w-72 rounded-[2rem] org-sand p-5"><div className="aspect-square rounded-2xl org-peach mb-3" /><p className="font-display font-black">Brass lamp</p><p className="text-sm"><b>{rs(2300)}</b> <s className="opacity-60">{rs(3199)}</s> <Tag tone="ok">{distributor}</Tag></p><p className="text-xs text-foreground-muted mt-1">{t('apps.demos.b2bPricing.moqNote', { moq: 100 })}</p></div></div>}
    </AppDemoShell>
  )
}
