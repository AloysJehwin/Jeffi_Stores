import { CheckCheck, ExternalLink, FileText, Mail, MessageCircle, MessageSquare } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatMoney } from '@jeffi/i18n'
import { CountUp, Reveal, Stagger, StaggerItem } from './motion'

// Static, illustrative previews of what the Messaging and Documents APIs produce (landing page + console).

// i18n-keys: controller.ecom.site.apiPoints.*
export const MESSAGING_POINT_KEYS = ['site.apiPoints.messaging.oneCall', 'site.apiPoints.messaging.templates', 'site.apiPoints.messaging.images', 'site.apiPoints.messaging.bulk'] as const
export const DOCUMENT_POINT_KEYS = ['site.apiPoints.documents.types', 'site.apiPoints.documents.gst', 'site.apiPoints.documents.designs', 'site.apiPoints.documents.bulk'] as const
/** For a store abroad, whose documents carry no GST. */
export const DOCUMENT_POINT_KEYS_ABROAD = ['site.apiPoints.documents.types', 'site.apiPoints.documents.sumsAbroad', 'site.apiPoints.documents.designs', 'site.apiPoints.documents.bulk'] as const

export const CHANNEL_ICON = { whatsapp: MessageCircle, sms: MessageSquare, email: Mail } as const

// No 'use client': server pages import the keys and rupees() from here too.
const still = 'motion-reduce:!transform-none motion-reduce:!opacity-100'

/** A WhatsApp order update: image header, body and a link button. */
export function WhatsAppPreview({ className = '' }: { className?: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className={`rounded-[1.5rem] org-sand p-3 ${className}`} aria-hidden>
      <Reveal className={`max-w-[17rem] rounded-2xl rounded-ss-sm bg-surface-elevated p-1.5 shadow-sm ${still}`} y={14}>
        <div className="relative h-28 overflow-hidden rounded-xl" style={{ background: 'linear-gradient(135deg, var(--org-burgundy), var(--org-gold) 60%, var(--org-gold-soft))' }}>
          <span className="ecom-float-slow absolute -end-6 -top-8 h-24 w-24 rounded-full border border-[var(--org-gold-soft)] opacity-60" />
          <span className="ecom-float absolute end-8 top-10 h-12 w-12 rounded-full border border-[var(--org-gold-soft)] opacity-40" />
          <div title={t('site.preview.drill')} className="absolute bottom-2 start-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-surface-elevated px-2 py-0.5 text-[10px] font-bold text-foreground">{t('site.preview.drill')}</div>
        </div>
        <div className="break-words px-2 pb-1 pt-2 text-[12.5px] leading-snug text-foreground">
          <p>{t.rich('site.preview.orderMessage', { b: chunks => <b>{chunks}</b> })}</p>
          <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-foreground-muted">10:42 <CheckCheck className="h-3 w-3 org-burgundy-text" /></p>
        </div>
        <div className="flex items-center justify-center gap-1.5 border-t border-border-default py-2 text-[12.5px] font-semibold ecom-accent-text">
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 truncate" title={t('site.preview.trackOrder')}>{t('site.preview.trackOrder')}</span>
        </div>
      </Reveal>
    </div>
  )
}

/** A miniature tax invoice; with a store's `currency` from abroad, a plain invoice in it. */
export function InvoicePreview({ className = '', currency }: { className?: string; currency?: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const abroad = currency ? (n: number) => formatMoney(n, { currency, locale }) : null
  const amounts = abroad ? [120, 30, 50].map(abroad) : ['5,507.63', '760.17', '1,687.50']
  const rows: [string, string, string][] = [[t('site.preview.drill'), '1', amounts[0]], [t('site.preview.drillBits'), '2', amounts[1]], [t('site.preview.gloves'), '10', amounts[2]]]
  const offer = abroad ? t('site.preview.offerAbroad') : t('site.preview.festiveOffer')
  return (
    <div className={`rounded-2xl bg-surface-elevated p-4 text-foreground shadow-sm ${className}`} aria-hidden>
      <div className="org-band-burgundy -mx-4 -mt-4 mb-3 flex items-end justify-between gap-3 rounded-t-2xl px-4 py-3">
        <div className="min-w-0 break-words"><div className="text-[9px] uppercase tracking-[0.18em] opacity-70">Nova Retail</div><div className="font-display text-base font-black">{abroad ? t('site.api.invoice') : t('site.preview.taxInvoice')}</div></div>
        <div className="shrink-0 text-end text-[10px] leading-tight opacity-80">INV/2026/0148<br />{formatDate('2026-10-14T12:00:00+05:30', locale)}</div>
      </div>
      <div className="ecom-zari -mx-4 -mt-3 mb-3" />
      <div className="grid grid-cols-[minmax(0,1fr)_2rem_4.5rem] gap-x-2 border-b border-border-default pb-1 text-[9px] font-bold uppercase tracking-wider text-foreground-muted">
        <span className="truncate">{t('site.preview.item')}</span><span className="truncate text-end">{t('site.preview.qty')}</span><span className="truncate text-end">{t('site.preview.amount')}</span>
      </div>
      <Stagger>
        {rows.map(([d, q, a]) => (
          <StaggerItem key={d} className={`grid grid-cols-[minmax(0,1fr)_2rem_4.5rem] gap-x-2 border-b border-border-default py-1 text-[11px] ${still}`}>
            <span className="truncate" title={d}>{d}</span><span className="text-end">{q}</span><span className="text-end tabular-nums">{abroad ? a : <>₹{a}</>}</span>
          </StaggerItem>
        ))}
      </Stagger>
      <div className="ms-auto mt-2 w-40 max-w-full space-y-0.5 text-[10.5px]">
        <div className="flex justify-between gap-2 text-foreground-muted"><span className="min-w-0 truncate" title={offer}>{offer}</span><span className="shrink-0">{abroad ? `−${abroad(10)}` : '−₹397.76'}</span></div>
        {!abroad && <div className="flex justify-between gap-2 text-foreground-muted"><span className="min-w-0 truncate">CGST + SGST</span><span className="shrink-0">₹1,214.18</span></div>}
        <div className="flex justify-between border-t border-[var(--org-gold)] pt-1 text-[12px] font-bold"><span className="min-w-0 truncate" title={t('site.preview.total')}>{t('site.preview.total')}</span>{abroad ? <span className="shrink-0 tabular-nums">{abroad(190)}</span> : <CountUp value={8771.72} format="inr" decimals={2} />}</div>
      </div>
      <div className="mt-3 flex items-center gap-1.5 text-[10px] text-foreground-muted"><FileText className="h-3 w-3 shrink-0" /><span className="min-w-0 break-words">{t('site.preview.pdfLink')}</span></div>
    </div>
  )
}

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
