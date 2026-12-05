'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Truck, ClipboardList, PackageCheck, Boxes } from 'lucide-react'
import { AppDemoShell, useSteps, Field, Panel, Table, Tag, Stat, Done, rs, type DemoStep } from './kit'

export default function SuppliersDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'add', label: t('apps.demos.suppliers.stepAdd'), icon: Truck },
    { id: 'po', label: t('apps.demos.suppliers.stepPo'), icon: ClipboardList },
    { id: 'grn', label: t('apps.demos.suppliers.stepGrn'), icon: PackageCheck },
    { id: 'stock', label: t('apps.demos.suppliers.stepStock'), icon: Boxes },
  ]
  const s = useSteps(STEPS)
  const [received, setReceived] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.suppliers.caption')}>
      {s.step === 'add' && (
        <div className="h-full max-w-md grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          <div className="sm:col-span-2"><Field label={t('apps.demos.suppliers.supplier')} value="Kiln & Co. Ceramics" /></div>
          <Field label="GSTIN" value="33AABCK1234F1Z5" />
          <Field label={t('apps.demos.suppliers.paymentTerms')} value={t('apps.words.net30')} />
          <Field label={t('apps.words.contact')} value="orders@kilnco.in" />
          <Field label={t('apps.demos.suppliers.leadTime')} value={t('apps.words.days', { count: 7 })} />
        </div>
      )}
      {s.step === 'po' && (
        <Panel title="PO-0031 · Kiln & Co." action={<Tag tone="warn">{t('apps.words.sent')}</Tag>}>
          <Table cols={[t('apps.words.item'), t('apps.words.qty'), t('apps.demos.suppliers.unitCost'), t('apps.words.total')]} rows={[['Clay mug set', 24, rs(310), rs(7440)], ['Stoneware plate', 12, rs(220), rs(2640)]]} />
        </Panel>
      )}
      {s.step === 'grn' && (
        <Done icon={PackageCheck} title={t('apps.demos.suppliers.arrived')} copy={t('apps.demos.suppliers.arrivedCopy', { po: 'PO-0031' })} done={received} onAction={() => setReceived(true)} actionLabel={t('apps.demos.suppliers.postReceipt')} doneLabel={t('apps.demos.suppliers.posted', { id: 'GRN-0022' })} action={<Tag tone="ok">{t('apps.demos.suppliers.unitsReceived', { count: 36 })}</Tag>} />
      )}
      {s.step === 'stock' && (
        <div className="h-full flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3"><Stat label="Clay mug set" value={received ? 27 : 3} tone="accent" /><Stat label="Stoneware plate" value={received ? 12 : 0} /></div>
          <Table cols={[t('apps.words.when'), t('apps.demos.suppliers.movement'), t('apps.demos.suppliers.ref')]} rows={[[t('apps.words.justNow'), '+24 Clay mug set', 'GRN-0022'], [t('apps.words.justNow'), '+12 Stoneware plate', 'GRN-0022'], [t('apps.words.daysAgo', { count: 3 }), '−5 Clay mug set', t('apps.words.orderRef', { id: '#1042' })]]} />
        </div>
      )}
    </AppDemoShell>
  )
}
