'use client'

import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { ShoppingBag, ReceiptText, Percent, FileSpreadsheet } from 'lucide-react'
import { Zari } from '@controller/app/(ecom)/ecom/_ui/motion'
import { useSampleDate, Tag, rs, type DemoStep } from './kit'
import { CARD, Film, Mini, Num, Press, Rise, Row, Seal, SplitBar, useFilm } from './motion-b'

export default function GstDemo() {
  const t = useTranslations('controller.ecom')
  const sampleDate = useSampleDate()
  const STEPS: DemoStep[] = [
    { id: 'order', label: t('apps.words.order'), icon: ShoppingBag },
    { id: 'invoice', label: t('apps.demos.gst.stepInvoice'), icon: ReceiptText },
    { id: 'split', label: 'CGST / SGST / IGST', icon: Percent },
    { id: 'gstr', label: t('apps.demos.gst.stepGstr'), icon: FileSpreadsheet },
  ]
  const film = useFilm(STEPS, [3, 5, 3, 4])
  const b = film.beat
  const orders = [
    { id: '#1043', place: t('apps.demos.gst.intra', { state: 'Tamil Nadu' }), taxable: 2118, gst: 381, total: 2499, tax: 'CGST + SGST' },
    { id: '#1040', place: t('apps.demos.gst.inter', { state: 'Karnataka' }), taxable: 1016, gst: 183, total: 1199, tax: 'IGST' },
  ]
  const returns: [string, number][] = [[t('apps.demos.gst.taxable'), 156102], ['CGST', 9849], ['SGST', 9849], ['IGST', 8400]]
  return (
    <Film film={film} caption={t('apps.demos.gst.caption')}>
      {film.step === 'order' && orders.map((o, i) => (
        <Rise key={o.id} show={b >= i + 1} x={-24} y={0} className={CARD}>
          <div className="flex items-baseline justify-between gap-2">
            <b className="text-sm">{o.id}</b>
            <span className="min-w-0 truncate text-xs text-foreground-muted">{o.place}</span>
          </div>
          <div className="mt-2 space-y-1">
            <Row label={t('apps.demos.gst.taxable')} value={rs(o.taxable)} />
            <Row label="GST" value={rs(o.gst)} />
            <Row label={t('apps.words.total')} value={<Num on={b >= i + 1} value={o.total} />} strong />
          </div>
          <Rise show={b >= 3} y={6} className="mt-2"><Tag tone="warn">{o.tax}</Tag></Rise>
        </Rise>
      ))}

      {film.step === 'invoice' && (
        <>
          <Press pressed={b >= 1} done={b >= 2} label={t('apps.demos.gst.invoiceTitle')} doneLabel="INV-2024-0177" onClick={film.finish} />
          <Rise show={b >= 2} y={24} className={clsx(CARD, 'space-y-1.5')}>
            <Zari />
            <p className="truncate text-xs text-foreground-muted">{'Nova Retail LLP · GSTIN 33AAGFN5678R1Z4'}</p>
            <p className="text-sm font-semibold">{'Wireless Headphones · HSN 85183000'}</p>
            <Rise show={b >= 3} y={6}><Row label={t('apps.demos.gst.taxable')} value={rs(2118)} /></Rise>
            <Rise show={b >= 4} y={6} className="space-y-1.5">
              <Row label="CGST 9%" value="₹190.50" />
              <Row label="SGST 9%" value="₹190.50" />
              <Row label={t('apps.words.total')} value={<Num on={b >= 4} value={2499} />} strong />
            </Rise>
          </Rise>
          <Rise show={b >= 5}><Tag tone="ok">{t('apps.demos.gst.emailed')}</Tag></Rise>
          <p className="hidden text-sm text-foreground-secondary sm:block">{t('apps.demos.gst.invoiceCopy')}</p>
        </>
      )}

      {film.step === 'split' && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
            <Mini label="CGST 9%" value={<Num on={b >= 1} value={190.5} decimals={2} />} accent />
            <Mini label="SGST 9%" value={<Num on={b >= 2} value={190.5} decimals={2} />} accent />
            <Mini label="IGST" value={rs(0)} />
          </div>
          <SplitBar on={b >= 2} parts={[{ pct: 50, tone: 'burgundy' }, { pct: 50, tone: 'gold' }]} />
          <Rise show={b >= 3} className={clsx(CARD, 'space-y-1')}>
            <Row label={t('apps.demos.gst.line')} value="Wireless Headphones" />
            <Row label="HSN" value="85183000" />
            <Row label={t('apps.demos.gst.rate')} value="18%" />
            <Row label={t('apps.demos.gst.tax')} value={rs(381)} strong />
          </Rise>
          <p className="text-sm text-foreground-secondary">{t('apps.demos.gst.splitNote')}</p>
        </>
      )}

      {film.step === 'gstr' && (
        <>
          <h3 className="font-display text-lg font-black">{t('apps.demos.gst.gstrTitle', { month: sampleDate(10, 1, { month: 'long' }) })}</h3>
          <div className={clsx(CARD, 'space-y-1.5')}>
            <Row label={t('apps.demos.gst.invoices')} value={<Num on={b >= 1} value={38} format="number" />} />
            {returns.map(([label, v]) => <Row key={label} label={label} value={<Num on={b >= 1} value={v} />} />)}
            <Row label={t('apps.demos.gst.totalTax')} value={<Num on={b >= 2} value={28098} />} strong />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-2">
              <Press pressed={b >= 2} done={b >= 3} label={t('apps.demos.gst.exportGstr')} doneLabel={t('apps.words.exported')} onClick={film.finish} />
              <Rise show={b >= 4} y={6}><Tag tone="ok">gstr1-2024-10.json</Tag></Rise>
            </div>
            <Seal show={b >= 3} label={t('apps.demos.gst.sealReady')} />
          </div>
          <p className="hidden text-sm text-foreground-secondary sm:block">{t('apps.demos.gst.gstrCopy')}</p>
        </>
      )}
    </Film>
  )
}
