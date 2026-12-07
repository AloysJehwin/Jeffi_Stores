'use client'

import { useTranslations } from 'next-intl'
import { ScanLine, ShoppingCart, Banknote, ReceiptText, QrCode, CreditCard } from 'lucide-react'
import clsx from 'clsx'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Barcode, Chip, Film, Head, Laser, Press, Printout, Row, Show, Tile, useSample } from './motion-a'

const ITEMS = [
  { item: 'mugSet', price: 899 },
  { item: 'napkins', price: 499 },
  { item: 'tray', price: 1499 },
] as const
const TOTAL = ITEMS.reduce((sum, i) => sum + i.price, 0)

export default function CashSaleDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'scan', label: t('apps.demos.cashSale.stepScan'), icon: ScanLine },
    { id: 'cart', label: t('apps.demos.cashSale.stepCart'), icon: ShoppingCart },
    { id: 'collect', label: t('apps.demos.cashSale.stepCollect'), icon: Banknote },
    { id: 'receipt', label: t('apps.demos.cashSale.stepReceipt'), icon: ReceiptText },
  ]
  const methods = [
    { label: t('apps.demos.cashSale.cash'), icon: Banknote },
    { label: t('apps.demos.cashSale.upiQr'), icon: QrCode },
    { label: t('apps.words.card'), icon: CreditCard },
  ]
  const line = (left: string, right: string) => <p className="flex justify-between gap-3"><span className="min-w-0 truncate">{left}</span><span className="shrink-0">{right}</span></p>
  const receipt = [
    <p key="shop" className="text-center font-display text-base font-black">Nova Shop</p>,
    <p key="gst" className="text-center text-foreground-muted">GSTIN 33AABCN0001A1Z9</p>,
    <hr key="a" className="border-dashed border-border-secondary" />,
    ...ITEMS.map(i => <div key={i.item}>{line(item(i.item), rs(i.price))}</div>),
    <div key="total" className="border-t border-dashed border-border-secondary pt-1.5 text-sm font-bold">{line(t('apps.words.total'), rs(TOTAL))}</div>,
    <p key="no" className="text-center text-foreground-muted">{t('apps.demos.cashSale.receiptNo', { id: 'CS-0088' })}</p>,
    <Barcode key="code" unit={1.5} className="h-8" />,
  ]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, receipt.length]} caption={t('apps.demos.cashSale.caption')}>
      {(step, beat) => (
        <>
          {step === 'scan' && (
            <>
              <Head title={t('apps.demos.cashSale.counterSale')} right={<Press icon={ScanLine} label={t('apps.demos.cashSale.scanNext')} tick={Math.min(beat, 3)} />} />
              <div className="relative mx-auto grid h-28 max-w-sm place-items-center rounded-[2rem] org-band-burgundy sm:h-40">
                <Laser on={beat < 3} />
                <Barcode className="h-14 sm:h-20" color="var(--org-band-text)" />
                <span className="absolute -top-1 right-0 grid h-10 w-10 place-items-center rounded-full bg-surface-elevated font-display text-lg font-black text-foreground shadow">
                  {Math.min(beat, 3)}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {ITEMS.map((i, n) => (
                  <Show key={i.item} when={beat > n} y={-18}>
                    <Row lead={<Tile kind={i.item} />} title={item(i.item)} right={<b className="text-sm tabular-nums text-foreground">{rs(i.price)}</b>} />
                  </Show>
                ))}
              </div>
            </>
          )}

          {step === 'cart' && (
            <>
              <Head title={t('apps.demos.cashSale.stepCart')} />
              <div className="space-y-2">
                {ITEMS.map((i, n) => (
                  <Show key={i.item} when={beat > n} x={28} y={0}>
                    <Row lead={<Tile kind={i.item} />} title={item(i.item)} sub={`1 × ${rs(i.price)}`} right={<b className="text-sm tabular-nums text-foreground">{rs(i.price)}</b>} />
                  </Show>
                ))}
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-3 rounded-2xl org-sand px-4 py-3">
                <span className="min-w-0 truncate text-sm font-semibold text-foreground-secondary">{t('apps.words.total')}</span>
                <CountUp value={ITEMS.slice(0, beat).reduce((sum, i) => sum + i.price, 0)} format="inr" duration={0.5} className="shrink-0 font-display text-3xl font-black ecom-accent-text" />
              </div>
            </>
          )}

          {step === 'collect' && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <h3 className="max-w-full break-words font-display text-3xl font-black tabular-nums text-foreground">{t('apps.demos.cashSale.collect', { amount: rs(TOTAL) })}</h3>
              <p className="mt-2 max-w-xs text-sm text-foreground-secondary">{t('apps.demos.cashSale.collectCopy')}</p>
              <div className="mt-4 grid w-full max-w-xs grid-cols-3 gap-2">
                {methods.map((m, i) => {
                  const Icon = m.icon
                  const chosen = i === 0 && beat >= 1
                  return (
                    <span key={m.label} className={clsx('grid min-w-0 grid-cols-1 content-start justify-items-center gap-1 rounded-2xl px-1.5 py-3 text-xs font-semibold transition-colors duration-300', chosen ? 'org-burgundy-bg' : 'org-sand text-foreground')}>
                      <Icon className="h-6 w-6 shrink-0" />
                      <span className="max-w-full break-words" title={m.label}>{m.label}</span>
                    </span>
                  )
                })}
              </div>
              <div className="mt-4"><Press icon={Banknote} label={t('apps.demos.cashSale.cashReceived')} done={beat >= 2} doneLabel={t('apps.demos.cashSale.paidCash')} /></div>
              <Show when={beat >= 3} className="mt-3"><Chip tone="ok">{t('apps.demos.cashSale.stockDeducted')}</Chip></Show>
            </div>
          )}

          {step === 'receipt' && <Printout lines={receipt} shown={beat} />}
        </>
      )}
    </Film>
  )
}
