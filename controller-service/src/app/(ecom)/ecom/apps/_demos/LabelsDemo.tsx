'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ShoppingBag, Tag as TagIcon, Printer, ScanLine } from 'lucide-react'
import { AppDemoShell, useSteps, Done, Table, Tag, type DemoStep } from './kit'

export default function LabelsDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'order', label: t('apps.words.order'), icon: ShoppingBag },
    { id: 'label', label: t('apps.demos.labels.stepLabel'), icon: TagIcon },
    { id: 'print', label: t('apps.words.print'), icon: Printer },
    { id: 'scan', label: t('apps.demos.labels.stepScan'), icon: ScanLine },
  ]
  const s = useSteps(STEPS)
  const [gen, setGen] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.labels.caption')}>
      {s.step === 'order' && <Table cols={[t('apps.words.order'), 'AWB', t('apps.demos.labels.courier'), t('apps.demos.labels.label')]} rows={[['#1043', '1349 2211 0087', 'Delhivery', <Tag key="t" tone="warn">{t('apps.demos.labels.notPrinted')}</Tag>]]} />}
      {s.step === 'label' && <Done icon={TagIcon} title={t('apps.demos.labels.shippingTitle')} copy={t('apps.demos.labels.shippingCopy')} done={gen} onAction={() => setGen(true)} actionLabel={t('apps.demos.labels.stepLabel')} doneLabel={t('apps.words.labelReady')} action={<Tag tone="ok">LB-1043.pdf</Tag>} />}
      {(s.step === 'print' || s.step === 'scan') && (
        <div className="h-full grid place-items-center">
          <div className="w-full max-w-72 sm:w-72 rounded-2xl bg-surface-elevated p-5 space-y-3">
            <p className="font-display font-black">Delhivery · Surface</p>
            <div className="h-14 bg-[repeating-linear-gradient(90deg,#1b1714_0_2px,transparent_2px_5px)] rounded" />
            <p className="font-mono text-sm">1349 2211 0087</p>
            <p className="text-xs text-foreground-secondary">{t('apps.demos.labels.to', { address: 'Alex Morgan · Chennai 600001' })}<br />{t('apps.demos.labels.from', { address: 'Nova Shop · Chennai 600017' })}</p>
            {s.step === 'scan' && <Tag tone="ok">{t('apps.demos.labels.scanned', { time: '15:40' })}</Tag>}
          </div>
        </div>
      )}
    </AppDemoShell>
  )
}
