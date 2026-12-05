'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ScanLine, ShoppingCart, Banknote, ReceiptText } from 'lucide-react'
import { AppDemoShell, useSteps, Panel, Btn, Table, Tag, Done, rs, type DemoStep } from './kit'

const ITEMS = [['Clay mug set', 899], ['Cotton napkins', 499], ['Oak tray', 1499]] as const

export default function CashSaleDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'scan', label: t('apps.demos.cashSale.stepScan'), icon: ScanLine },
    { id: 'cart', label: t('apps.demos.cashSale.stepCart'), icon: ShoppingCart },
    { id: 'collect', label: t('apps.demos.cashSale.stepCollect'), icon: Banknote },
    { id: 'receipt', label: t('apps.demos.cashSale.stepReceipt'), icon: ReceiptText },
  ]
  const s = useSteps(STEPS)
  const [n, setN] = useState(1)
  const [paid, setPaid] = useState(false)
  const total = ITEMS.slice(0, n).reduce((a, [, p]) => a + p, 0)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.cashSale.caption')}>
      {s.step === 'scan' && (
        <Panel title={t('apps.demos.cashSale.counterSale')} action={<Btn onClick={() => setN(x => Math.min(3, x + 1))} disabled={n >= 3}><ScanLine className="w-3.5 h-3.5" /> {t('apps.demos.cashSale.scanNext')}</Btn>}>
          <div className="h-full grid place-items-center"><div className="rounded-[2rem] org-sand w-48 h-48 sm:w-64 sm:h-64 grid place-items-center"><span className="font-display font-black text-5xl">{n}</span></div></div>
        </Panel>
      )}
      {s.step === 'cart' && (
        <Panel title={t('apps.demos.cashSale.stepCart')}>
          <Table cols={[t('apps.words.item'), t('apps.words.qty'), t('apps.words.price')]} rows={[...ITEMS.slice(0, n).map(([i, p]) => [i, 1, rs(p)]), [<b key="t">{t('apps.words.total')}</b>, '', <b key="v">{rs(total)}</b>]]} />
        </Panel>
      )}
      {s.step === 'collect' && (
        <Done icon={Banknote} title={t('apps.demos.cashSale.collect', { amount: rs(total) })} copy={t('apps.demos.cashSale.collectCopy')} done={paid} onAction={() => setPaid(true)} actionLabel={t('apps.demos.cashSale.cashReceived')} doneLabel={t('apps.demos.cashSale.paidCash')} action={<Tag tone="ok">{t('apps.demos.cashSale.stockDeducted')}</Tag>} />
      )}
      {s.step === 'receipt' && (
        <div className="h-full grid place-items-center">
          <div className="w-full max-w-72 sm:w-72 rounded-2xl bg-surface-elevated p-5 font-mono text-xs space-y-1">
            <p className="font-display font-black text-base font-sans">Nova Shop</p>
            <p className="text-foreground-muted">GSTIN 33AABCN0001A1Z9</p>
            <hr className="my-2 border-border-default" />
            {ITEMS.slice(0, n).map(([i, p]) => <p key={i} className="flex justify-between gap-3"><span>{i}</span><span>{rs(p)}</span></p>)}
            <hr className="my-2 border-border-default" />
            <p className="flex justify-between font-bold"><span>{t('apps.words.total')}</span><span>{rs(total)}</span></p>
            <p className="text-foreground-muted">{t('apps.demos.cashSale.receiptNo', { id: 'CS-0088' })}</p>
          </div>
        </div>
      )}
    </AppDemoShell>
  )
}
