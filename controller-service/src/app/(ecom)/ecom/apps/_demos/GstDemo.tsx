'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ShoppingBag, ReceiptText, Percent, FileSpreadsheet } from 'lucide-react'
import { AppDemoShell, useSteps, useSampleDate, Done, Table, Tag, Stat, rs, type DemoStep } from './kit'

export default function GstDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'order', label: t('apps.words.order'), icon: ShoppingBag },
    { id: 'invoice', label: t('apps.demos.gst.stepInvoice'), icon: ReceiptText },
    { id: 'split', label: 'CGST / SGST / IGST', icon: Percent },
    { id: 'gstr', label: t('apps.demos.gst.stepGstr'), icon: FileSpreadsheet },
  ]
  const s = useSteps(STEPS)
  const [inv, setInv] = useState(false)
  const [exp, setExp] = useState(false)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.gst.caption')}>
      {s.step === 'order' && <Table cols={[t('apps.words.order'), t('apps.demos.gst.buyerState'), t('apps.demos.gst.taxable'), 'GST', t('apps.words.total')]} rows={[['#1043', t('apps.demos.gst.intra', { state: 'Tamil Nadu' }), rs(2118), rs(381), rs(2499)], ['#1040', t('apps.demos.gst.inter', { state: 'Karnataka' }), rs(1016), rs(183), rs(1199)]]} />}
      {s.step === 'invoice' && <Done icon={ReceiptText} title={t('apps.demos.gst.invoiceTitle')} copy={t('apps.demos.gst.invoiceCopy')} done={inv} onAction={() => setInv(true)} actionLabel={t('apps.words.generate')} doneLabel="INV-2024-0177" action={<Tag tone="ok">{t('apps.demos.gst.emailed')}</Tag>} />}
      {s.step === 'split' && (
        <div className="h-full flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1"><Stat label="CGST 9%" value={rs(190.5)} /><Stat label="SGST 9%" value={rs(190.5)} /><Stat label="IGST" value={rs(0)} /></div>
          <Table cols={[t('apps.demos.gst.line'), 'HSN', t('apps.demos.gst.taxable'), t('apps.demos.gst.rate'), t('apps.demos.gst.tax')]} rows={[['Wireless Headphones', '85183000', rs(2118), '18%', rs(381)]]} />
          <p className="text-sm text-foreground-secondary">{t('apps.demos.gst.splitNote')}</p>
        </div>
      )}
      {s.step === 'gstr' && <Done icon={FileSpreadsheet} title={t('apps.demos.gst.gstrTitle', { month: sampleDate(10, 1, { month: 'long' }) })} copy={t('apps.demos.gst.gstrCopy')} done={exp} onAction={() => setExp(true)} actionLabel={t('apps.demos.gst.exportGstr')} doneLabel={t('apps.words.exported')} action={<Tag tone="ok">gstr1-2024-10.json</Tag>} />}
    </AppDemoShell>
  )
}
