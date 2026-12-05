'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ShoppingBag, FileText, Printer } from 'lucide-react'
import { AppDemoShell, useSteps, Done, Table, Tag, rs, type DemoStep } from './kit'

export default function PackingSlipsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'order', label: t('apps.demos.packingSlips.stepOrder'), icon: ShoppingBag },
    { id: 'generate', label: t('apps.demos.packingSlips.stepGenerate'), icon: FileText },
    { id: 'print', label: t('apps.words.print'), icon: Printer },
  ]
  const s = useSteps(STEPS)
  const [gen, setGen] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.packingSlips.caption')}>
      {s.step === 'order' && <Table cols={[t('apps.words.order'), t('apps.words.customer'), t('apps.demos.packingSlips.items'), t('apps.words.status')]} rows={[['#1043', 'Alex Morgan', 1, <Tag key="t" tone="warn">{t('apps.demos.packingSlips.packing')}</Tag>], ['#1042', 'Priya S.', 2, <Tag key="t" tone="ok">{t('apps.words.shipped')}</Tag>]]} />}
      {s.step === 'generate' && <Done icon={FileText} title={t('apps.demos.packingSlips.gstTitle')} copy={t('apps.demos.packingSlips.gstCopy')} done={gen} onAction={() => setGen(true)} actionLabel={t('apps.words.generate')} doneLabel={t('apps.demos.packingSlips.slipReady')} action={<Tag tone="ok">PS-1043.pdf</Tag>} />}
      {s.step === 'print' && (
        <div className="h-full grid place-items-center">
          <div className="w-full max-w-80 sm:w-80 rounded-2xl bg-surface-elevated p-5 text-xs space-y-2">
            <p className="font-display font-black text-base">{t('apps.demos.packingSlips.slipTitle', { id: '#1043' })}</p>
            <p className="text-foreground-muted">Nova Shop · GSTIN 33AABCN0001A1Z9</p>
            <hr className="border-border-default" />
            <p className="flex justify-between gap-3"><span>Wireless Headphones · 85183000</span><span>{rs(2499)}</span></p>
            <p className="flex justify-between gap-3 text-foreground-muted"><span>CGST 9% + SGST 9%</span><span>{rs(381)}</span></p>
            <hr className="border-border-default" />
            <p>{t('apps.demos.packingSlips.deliverTo', { address: 'Alex Morgan, 14 Marina Ave, Chennai 600001' })}</p>
          </div>
        </div>
      )}
    </AppDemoShell>
  )
}
