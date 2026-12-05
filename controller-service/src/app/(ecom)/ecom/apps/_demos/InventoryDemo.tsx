'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Boxes, AlertTriangle, SlidersHorizontal, Barcode, ClipboardList } from 'lucide-react'
import { AppDemoShell, useSteps, Panel, Btn, Table, Tag, Stat, Done, type DemoStep } from './kit'

const ROWS = [
  ['Wireless Headphones', 'NS-HD-01', 42, 10],
  ['Clay mug set', 'NS-MG-04', 3, 8],
  ['Brass lamp', 'NS-LP-02', 17, 5],
  ['Linen throw', 'NS-TH-09', 0, 6],
] as const

export default function InventoryDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'stock', label: t('apps.demos.inventory.stepStock'), icon: Boxes },
    { id: 'alert', label: t('apps.demos.inventory.stepAlert'), icon: AlertTriangle },
    { id: 'adjust', label: t('apps.demos.inventory.stepAdjust'), icon: SlidersHorizontal },
    { id: 'serials', label: t('apps.demos.inventory.stepSerials'), icon: Barcode },
    { id: 'reorder', label: t('apps.demos.inventory.stepReorder'), icon: ClipboardList },
  ]
  const s = useSteps(STEPS)
  const [mug, setMug] = useState(3)
  const [po, setPo] = useState(false)
  const tone = (q: number, min: number) => (q === 0 ? 'bad' : q <= min ? 'warn' : 'ok')
  const label = (q: number, min: number) => (q === 0 ? t('apps.demos.inventory.outOfStock') : q <= min ? t('apps.demos.inventory.low') : t('apps.words.inStock'))
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.inventory.caption')}>
      {s.step === 'stock' && (
        <Panel title={t('apps.demos.inventory.onHandTitle')}>
          <Table cols={[t('apps.words.product'), 'SKU', t('apps.demos.inventory.onHand'), t('apps.demos.inventory.min'), t('apps.words.status')]} rows={ROWS.map(([n, sku, q, m]) => [n, sku, q, m, <Tag key="t" tone={tone(q, m)}>{label(q, m)}</Tag>])} />
        </Panel>
      )}
      {s.step === 'alert' && (
        <div className="h-full flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1"><Stat label={t('apps.words.lowStock')} value={1} tone="accent" /><Stat label={t('apps.demos.inventory.outOfStock')} value={1} /><Stat label={t('apps.demos.inventory.skusTracked')} value={ROWS.length} /></div>
          <div className="rounded-2xl org-peach p-5">
            <p className="font-display font-black text-lg text-foreground">{t('apps.demos.inventory.runningLow', { product: 'Clay mug set' })}</p>
            <p className="text-sm text-foreground-secondary mt-1">{t('apps.demos.inventory.lowDetail', { left: 3, min: 8 })}</p>
          </div>
        </div>
      )}
      {s.step === 'adjust' && (
        <Panel title={t('apps.demos.inventory.adjustTitle', { product: 'Clay mug set' })}>
          <div className="max-w-md space-y-4">
            <div className="flex items-center gap-4"><Btn tone="sand" onClick={() => setMug(m => Math.max(0, m - 1))}>−</Btn><span className="font-display font-black text-4xl tabular-nums w-16 text-center">{mug}</span><Btn tone="sand" onClick={() => setMug(m => m + 1)}>+</Btn></div>
            <Table cols={[t('apps.words.when'), t('apps.demos.inventory.change'), t('apps.words.reason')]} rows={[[t('apps.words.justNow'), `${mug - 3 >= 0 ? '+' : ''}${mug - 3}`, t('apps.demos.inventory.manualCount')], [t('apps.words.daysAgo', { count: 2 }), '−5', t('apps.words.orderRef', { id: '#1042' })], [t('apps.words.daysAgo', { count: 6 }), '+12', 'GRN-0021']]} />
          </div>
        </Panel>
      )}
      {s.step === 'serials' && (
        <Panel title={t('apps.demos.inventory.batchTitle', { product: 'Wireless Headphones', batch: 'B-2406' })}>
          <Table cols={[t('apps.demos.inventory.serial'), t('apps.demos.inventory.batch'), t('apps.demos.inventory.expiry'), t('apps.words.status')]} rows={['SN-77012', 'SN-77013', 'SN-77014', 'SN-77015'].map((sn, i) => [sn, 'B-2406', '—', <Tag key="t" tone={i === 1 ? 'warn' : 'ok'}>{i === 1 ? t('apps.demos.inventory.sold') : t('apps.demos.inventory.available')}</Tag>])} />
        </Panel>
      )}
      {s.step === 'reorder' && (
        <Done icon={ClipboardList} title={t('apps.demos.inventory.reorderTitle')} copy={t('apps.demos.inventory.reorderCopy', { qty: 24, product: 'Clay mug set', supplier: 'Kiln & Co.' })} done={po} onAction={() => setPo(true)} actionLabel={t('apps.demos.inventory.raisePo')} doneLabel={t('apps.demos.inventory.poRaised', { id: 'PO-0031' })} action={<Tag tone="ok">{t('apps.demos.inventory.sentToSupplier')}</Tag>} />
      )}
    </AppDemoShell>
  )
}
