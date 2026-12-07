'use client'

import { useTranslations } from 'next-intl'
import { FileSignature, Send, ThumbsUp, ShoppingBag, ArrowDown } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Chip, Film, Head, Press, Row, Show, Sparkle, Stamp, Status, useSample } from './motion-a'

const LINES = [
  { item: 'mugSet', qty: 40, unit: 760 },
  { item: 'plate', qty: 60, unit: 190 },
  { item: 'tray', qty: 10, unit: 900 },
] as const
const GST = 12
const withTax = (qty: number, unit: number) => Math.round((qty * unit * (100 + GST)) / 100)
const TOTAL = LINES.reduce((sum, l) => sum + withTax(l.qty, l.unit), 0)
const COLS = 'grid grid-cols-[minmax(0,1fr)_2rem_3.25rem_4.5rem] items-center gap-2 px-3 sm:grid-cols-[minmax(0,1fr)_3rem_5rem_6rem]'

export default function QuotationsDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'build', label: t('apps.demos.quotations.stepBuild'), icon: FileSignature },
    { id: 'send', label: t('apps.words.send'), icon: Send },
    { id: 'accept', label: t('apps.demos.quotations.stepAccept'), icon: ThumbsUp },
    { id: 'convert', label: t('apps.demos.quotations.stepConvert'), icon: ShoppingBag },
  ]
  return (
    <Film steps={STEPS} beats={[5, 4, 3, 4]} caption={t('apps.demos.quotations.caption')}>
      {(step, beat) => (
        <>
          {step === 'build' && (
            <>
              <Head title="QT-0017 · Meridian Cafés" right={<Status tone="neutral" label={t('apps.demos.quotations.draft')} />} />
              <div className="overflow-x-auto overflow-y-hidden rounded-2xl bg-surface-elevated">
                <div className={`${COLS} org-sand py-2 text-[11px] font-semibold text-foreground-secondary`}>
                  <span className="truncate">{t('apps.words.item')}</span>
                  <span className="truncate text-right">{t('apps.words.qty')}</span>
                  <span className="truncate text-right">{t('apps.demos.quotations.unit')}</span>
                  <span className="truncate text-right">{t('apps.words.total')}</span>
                </div>
                {LINES.map((l, i) => (
                  <Show key={l.item} when={beat > i} y={8} className={`${COLS} border-t border-border-default py-2.5 text-xs tabular-nums`}>
                    <span className="min-w-0">
                      <span className="line-clamp-2 font-semibold leading-snug text-foreground">{item(l.item)}</span>
                      <span className="text-[11px] text-foreground-muted">GST {GST}%</span>
                    </span>
                    <span className="text-right text-foreground-secondary">{l.qty}</span>
                    <span className="text-right text-foreground-secondary">{rs(l.unit)}</span>
                    <span className="text-right font-semibold text-foreground">{rs(withTax(l.qty, l.unit))}</span>
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="relative mt-3 flex items-baseline justify-between gap-3 rounded-2xl org-rose px-4 py-3">
                <span className="min-w-0 truncate text-sm font-semibold text-foreground-secondary">{t('apps.demos.quotations.grandTotal')}</span>
                <CountUp value={beat >= 4 ? TOTAL : 0} format="inr" className="shrink-0 font-display text-2xl font-black ecom-accent-text sm:text-3xl" />
                <Sparkle when={beat >= 5} className="absolute -top-2 right-0 h-6 w-6" />
              </Show>
            </>
          )}

          {step === 'send' && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="relative w-40">
                <div aria-hidden className="space-y-2 rounded-2xl bg-surface-elevated p-4 shadow-lg">
                  <span className="block h-2.5 w-1/2 rounded-full org-burgundy-bg" />
                  <span className="block h-1.5 rounded-full org-sand" />
                  <span className="block h-1.5 rounded-full org-sand" />
                  <span className="block h-1.5 w-3/4 rounded-full org-sand" />
                  <span className="ml-auto block h-2.5 w-1/3 rounded-full org-gold-soft" />
                </div>
                <Show when={beat >= 2} x={-90} y={40} className="absolute -right-5 -top-4">
                  <span className="grid h-11 w-11 place-items-center rounded-full org-burgundy-bg"><Send className="h-5 w-5" /></span>
                </Show>
              </div>
              <h3 className="mt-4 font-display text-xl font-black text-foreground">{t('apps.demos.quotations.sendTitle')}</h3>
              <p className="mt-1 max-w-xs text-sm text-foreground-secondary">{t('apps.demos.quotations.sendCopy')}</p>
              <div className="mt-3 max-w-full"><Press icon={Send} label={t('apps.demos.quotations.sendQuote')} done={beat >= 2} doneLabel={t('apps.words.sent')} /></div>
              <Show when={beat >= 3} className="mt-3"><Chip tone="ok">{t('apps.demos.quotations.opened', { count: 2 })}</Chip></Show>
            </div>
          )}

          {step === 'accept' && (
            <div className="grid h-full grid-cols-1 place-items-center">
              <div className="w-full max-w-sm rounded-[2rem] org-sand p-6 text-center">
                <p className="text-xs uppercase tracking-widest text-foreground-muted">{t('apps.demos.quotations.response')}</p>
                <Stamp when={beat >= 1} className="mt-5">
                  <span className="block rounded-2xl border-4 border-double ecom-accent-border break-words px-6 py-2 font-display text-2xl font-black uppercase org-burgundy-text">{t('apps.words.accepted')}</span>
                </Stamp>
                <Show when={beat >= 2} className="mt-5">
                  <p className="text-sm text-foreground-secondary">{t('apps.demos.quotations.acceptedDetail', { buyer: 'Meridian Cafés', quote: 'QT-0017', amount: rs(TOTAL) })}</p>
                </Show>
              </div>
            </div>
          )}

          {step === 'convert' && (
            <div className="flex h-full flex-col justify-center">
              <div className="mx-auto w-full max-w-sm">
                <Row title="QT-0017 · Meridian Cafés" sub={rs(TOTAL)} right={<Chip tone="ok">{t('apps.words.accepted')}</Chip>} />
                <Show when={beat >= 1} y={-10} className="my-2 flex justify-center"><ArrowDown aria-hidden className="h-6 w-6 org-gold-text" /></Show>
                <Show when={beat >= 2} y={-20} className="rounded-[1.125rem] border-2 border-border-secondary">
                  <Row title={t('apps.words.orderRef', { id: '#1044' })} sub={`Meridian Cafés · ${rs(TOTAL)}`} right={<Chip tone="bad">{t('apps.words.new')}</Chip>} />
                </Show>
              </div>
              <p className="mx-auto mt-3 max-w-xs text-center text-sm text-foreground-secondary">{t('apps.demos.quotations.convertCopy', { id: '#1044' })}</p>
              <div className="mt-3 flex flex-col items-center gap-2">
                <Press icon={ShoppingBag} label={t('apps.words.convert')} done={beat >= 2} doneLabel={t('apps.demos.quotations.orderCreated', { id: '#1044' })} />
                <Show when={beat >= 3}><Chip tone="ok">{t('apps.demos.quotations.invoiceReady')}</Chip></Show>
              </div>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
