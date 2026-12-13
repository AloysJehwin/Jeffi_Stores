'use client'

import { useTranslations } from 'next-intl'
import { FilePlus, BadgeCheck, Send, FilePen } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { rs, type DemoStep } from './kit'
import { Barcode, Chip, Film, Head, Press, Row, Show, Stamp, Status, Typed, useSample } from './motion-a'

const LINES = [
  { item: 'headphones', qty: 2, price: 2499 },
  { item: 'lamp', qty: 1, price: 3199 },
] as const

export default function InvoicesDemo() {
  const t = useTranslations('controller.ecom')
  const { item } = useSample()
  const STEPS: DemoStep[] = [
    { id: 'create', label: t('apps.demos.invoices.stepCreate'), icon: FilePlus },
    { id: 'finalize', label: t('apps.demos.invoices.stepFinalize'), icon: BadgeCheck },
    { id: 'share', label: t('apps.demos.invoices.stepShare'), icon: Send },
    { id: 'amend', label: t('apps.demos.invoices.stepAmend'), icon: FilePen },
  ]
  const taxable = 2 * 2499 + 3199
  const gst = Math.round(taxable * 0.18)
  return (
    <Film steps={STEPS} beats={[5, 4, 4, 4]} caption={t('apps.demos.invoices.caption')}>
      {(step, beat) => (
        <>
          {step === 'create' && (
            <>
              <Head title={t('apps.demos.invoices.newTitle')} right={<Chip>{t('apps.demos.invoices.autosaved')}</Chip>} />
              <div className="mb-2 rounded-2xl bg-surface-elevated px-3 py-2"><span className="text-[11px] text-foreground-muted">{t('apps.demos.invoices.buyer')}</span><p className="truncate text-sm font-semibold"><Typed text="Kaveri Traders, Chennai" run={beat >= 1} /></p><p className="truncate font-mono text-xs text-foreground-muted"><Typed text="GSTIN 33AAAAA0000A1Z5" run={beat >= 2} /></p></div>
              <div className="space-y-2">
                {LINES.map((l, i) => (
                  <Show key={l.item} when={beat >= i + 3} x={-14} y={0}>
                    <Row title={item(l.item)} sub={`${l.qty} × ${rs(l.price)} · GST 18%`} right={<b className="text-sm tabular-nums text-foreground">{rs(l.qty * l.price)}</b>} />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 5} className="mt-3"><Chip tone="ok">{t('apps.demos.invoices.inStock')}</Chip></Show>
            </>
          )}

          {step === 'finalize' && (
            <>
              <div className="rounded-2xl bg-surface-elevated p-4">
                <div className="flex items-center justify-between gap-2"><b className="font-display text-lg font-black">{t('apps.demos.invoices.invoiceNo', { id: 'INV-0042' })}</b><Status tone={beat >= 3 ? 'ok' : 'warn'} label={beat >= 3 ? t('apps.demos.invoices.final') : t('apps.demos.invoices.draft')} /></div>
                <div className="mt-3 space-y-1 text-sm">
                  <p className="flex justify-between"><span className="text-foreground-secondary">{t('apps.demos.invoices.taxable')}</span><span className="tabular-nums"><CountUp value={beat >= 1 ? taxable : 0} format="inr" /></span></p>
                  <p className="flex justify-between"><span className="text-foreground-secondary">GST 18%</span><span className="tabular-nums"><CountUp value={beat >= 2 ? gst : 0} format="inr" /></span></p>
                  <p className="flex justify-between border-t border-border-default pt-1 font-bold"><span>{t('apps.words.total')}</span><span className="tabular-nums"><CountUp value={beat >= 2 ? taxable + gst : 0} format="inr" /></span></p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3"><Press label={t('apps.demos.invoices.finalize')} done={beat >= 3} doneLabel={t('apps.demos.invoices.finalized', { id: 'INV-0042' })} /><Show when={beat >= 4}><Chip>{t('apps.demos.invoices.stockChecked')}</Chip></Show></div>
            </>
          )}

          {step === 'share' && (
            <>
              <Row title={t('apps.demos.invoices.invoiceNo', { id: 'INV-0042' })} sub="Kaveri Traders" right={<Status tone="warn" label={t('apps.demos.invoices.unpaid')} />} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Show when={beat >= 1}><Press label={t('apps.demos.invoices.downloadPdf')} /></Show>
                <Show when={beat >= 2}><Press label={t('apps.demos.invoices.emailIt')} done={beat >= 3} doneLabel={t('apps.demos.invoices.emailSent')} /></Show>
              </div>
              <Show when={beat >= 3} className="mt-3 flex items-center gap-3 rounded-2xl bg-surface-elevated p-3"><Barcode unit={1} className="h-12 w-16 shrink-0" /><p className="text-sm text-foreground-secondary">{t('apps.demos.invoices.qrHint')}</p></Show>
            </>
          )}

          {step === 'amend' && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <div className="relative w-full max-w-xs rounded-2xl bg-surface-elevated p-4 text-left">
                <b className="font-display text-lg font-black">{t('apps.demos.invoices.invoiceNo', { id: 'INV-0042' })}</b>
                <p className="mt-1 text-sm text-foreground-secondary">{t('apps.demos.invoices.amendNote')}</p>
                <Stamp when={beat >= 4} className="absolute -right-2 -top-3"><span className="rounded-full org-burgundy-bg px-3 py-1 text-xs font-bold">{t('apps.demos.invoices.amended')}</span></Stamp>
              </div>
              <Show when={beat >= 1}><Press icon={FilePen} label={t('apps.demos.invoices.amend')} done={beat >= 2} doneLabel={t('apps.demos.invoices.draftReady')} /></Show>
              <Show when={beat >= 3}><Press label={t('apps.demos.invoices.publishAmendment')} done={beat >= 4} doneLabel={t('apps.demos.invoices.published')} /></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
