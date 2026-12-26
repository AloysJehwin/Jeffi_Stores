import { Check } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { priceList } from '@jeffi/pricing'
import { loadMessagePricing } from '@/lib/billing/message-pricing'
import { SIGNUP_CREDIT_INR } from '@/lib/tenant-registry'
import { Eyebrow, Display, Pill, SandCard } from '../_ui'
import { CountUp, Reveal, Stagger, StaggerItem } from '../_ui/motion'
import { DOCUMENT_POINT_KEYS, InvoicePreview, MESSAGING_POINT_KEYS, WhatsAppPreview, rupees } from '../_ui/service-previews'

// Messaging and Documents as standalone APIs: usable with or without a store.
// Prices come from the sheet saved in Controller → Pricing → Message prices (and the live USD→INR rate), loaded first.
export default async function ApiServices() {
  const [t] = await Promise.all([getTranslations('controller.ecom'), loadMessagePricing()])
  const p = priceList()
  const docFrom = Math.min(...Object.values(p.documents))
  return (
    <section id="apis" className="w-full px-4 sm:px-6 lg:px-12 py-12 sm:py-24 max-sm:scroll-mt-16">
      <Reveal>
        <Eyebrow>{t('site.api.eyebrow')}</Eyebrow>
        <Display className="mt-3 max-w-3xl text-3xl sm:text-4xl lg:text-5xl">{t('site.api.title')}</Display>
        <p className="mt-4 max-w-2xl text-foreground-secondary">
          {t('site.api.body')}
        </p>
        <p className="mt-3 inline-flex items-center gap-2 text-xs text-foreground-muted"><span aria-hidden className="ecom-live-dot" />{t('site.api.livePrices')}</p>
      </Reveal>

      <Stagger className="mt-8 sm:mt-12 grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <StaggerItem className="flex min-w-0"><SandCard className="ecom-lift flex min-w-0 flex-1 flex-col max-sm:p-5">
          <div className="text-xs font-bold uppercase tracking-[0.18em] org-brown">{t('site.api.messagingEyebrow')}</div>
          <h3 className="mt-2 font-display text-xl sm:text-2xl font-black text-foreground">{t('site.api.messagingTitle')}</h3>
          <Points items={MESSAGING_POINT_KEYS} />
          <WhatsAppPreview className="mt-6" />
          <Prices
            items={[['WhatsApp', p.messages.whatsapp], ['SMS*', p.messages.sms], [t('site.api.email'), p.messages.email], [t('site.api.imageHosting'), p.media]]}
            footnote={t('site.api.perSendNote')}
            note={t('site.api.smsNote')}
          />
        </SandCard></StaggerItem>
        <StaggerItem className="flex min-w-0"><SandCard className="ecom-lift flex min-w-0 flex-1 flex-col max-sm:p-5">
          <div className="text-xs font-bold uppercase tracking-[0.18em] org-brown">{t('site.api.documentsEyebrow')}</div>
          <h3 className="mt-2 font-display text-xl sm:text-2xl font-black text-foreground">{t('site.api.documentsTitle')}</h3>
          <Points items={DOCUMENT_POINT_KEYS} />
          <InvoicePreview className="mt-6" />
          <Prices items={[[t('site.api.invoice'), p.documents.invoice], [t('site.api.quotation'), p.documents.quotation], [t('site.api.receipt'), p.documents.receipt], [t('site.api.label'), p.documents.label]]} footnote={t('site.api.perDocumentNote')} />
        </SandCard></StaggerItem>
      </Stagger>

      <div className="mt-8 flex flex-col items-stretch gap-3 sm:mt-10 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
        <Pill href="/signup" className="w-full sm:w-auto px-8 py-4 text-base">{t('site.api.getKey')}</Pill>
        <span className="text-center sm:text-start text-sm text-foreground-secondary">{t('site.api.footnote', { price: rupees(docFrom), credit: rupees(SIGNUP_CREDIT_INR) })}</span>
      </div>
    </section>
  )
}

// i18n-keys: controller.ecom.site.apiPoints.*
function Points({ items }: { items: readonly string[] }) {
  const t = useTranslations('controller.ecom')
  return (
    <ul className="mt-4 space-y-2 text-sm text-foreground-secondary">
      {items.map(key => <li key={key} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 org-brown" />{t(key)}</li>)}
    </ul>
  )
}

function Prices({ items, footnote, note }: { items: [string, number][]; footnote: string; note?: string }) {
  return (
    <div className="mt-auto pt-6">
      <dl className="grid grid-cols-2 gap-2">
        {items.map(([label, n]) => (
          <div key={label} className="min-w-0 rounded-2xl bg-surface-elevated px-3 py-2.5">
            <dd className="font-display text-lg font-black text-foreground"><CountUp value={n} format="inr" decimals={n % 1 ? 2 : 0} /></dd>
            <dt className="truncate text-xs text-foreground-secondary">{label}</dt>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-foreground-muted">{footnote}</p>
      {note && <p className="mt-1 text-xs text-foreground-muted">{note}</p>}
    </div>
  )
}
