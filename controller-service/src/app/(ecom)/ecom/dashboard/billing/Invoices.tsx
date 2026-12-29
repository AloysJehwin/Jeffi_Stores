import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { fmt, fmtIn } from '../_components/finance'
import Rise from '../wallet/Rise'
import Ltr from '@/components/ui/Ltr'

/** currency/total: an invoice in the store's own currency. error 'lut_missing': held, no number yet (platform-invoice.ts). */
export interface InvoiceRow { id: string; kind: string; number: string | null; view_url: string | null; total_inr: string; currency?: string | null; total?: string | null; error?: string | null; issued_at: Date | string }

// i18n-keys: controller.ecom.billing.invoices.kind.*
const KIND: Record<string, string> = { subscription: 'billing.invoices.kind.subscription', wallet_topup: 'billing.invoices.kind.walletTopup', site_design: 'billing.invoices.kind.siteDesign' }
const th = 'px-6 py-2 text-xs font-semibold'

/** The tax invoices Jeffi issued to this workspace (platform_invoices), newest first. */
export default function Invoices({ rows }: { rows: InvoiceRow[] }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const day = (d: Date | string) => new Date(d).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
  const total = (r: InvoiceRow) => (r.total != null && r.currency ? fmtIn(Number(r.total), r.currency, locale) : fmt(Number(r.total_inr)))
  const number = (r: InvoiceRow) => (r.number ? <Ltr>{r.number}</Ltr> : t('billing.invoices.held'))
  const held = rows.some(r => !r.number)
  return (
    <section className="rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4">
      <h2 className="mb-1 text-sm font-semibold uppercase tracking-widest text-foreground-muted">{t('billing.invoices.title')}</h2>
      <p className="text-sm text-foreground-secondary">{rows.length === 0 ? t('billing.invoices.empty') : t('billing.invoices.note')}</p>
      {held && <p className="mt-2 text-sm text-foreground-secondary">{t('billing.invoices.heldWhy')}</p>}
      {rows.length > 0 && (
        <>
        <ul className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 mt-4 divide-y divide-border-default border-t border-border-default sm:hidden">
          {rows.map((r, i) => (
            <Rise as="li" key={r.id} i={i} className="flex items-start justify-between gap-3 px-6 max-md:px-4 py-3">
              <div className="min-w-0">
                <p className="font-mono text-xs text-foreground [overflow-wrap:anywhere]">{number(r)}</p>
                <p className="mt-0.5 text-xs text-foreground-muted">{day(r.issued_at)} · {KIND[r.kind] ? t(KIND[r.kind]) : r.kind}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end">
                <span className="text-sm font-semibold tabular-nums text-foreground">{total(r)}</span>
                {r.view_url && <a href={r.view_url} target="_blank" rel="noreferrer" className="ecom-focus inline-flex min-h-11 items-center rounded ecom-accent-text text-sm font-semibold underline">{t('billing.invoices.view')}</a>}
              </div>
            </Rise>
          ))}
        </ul>
        <div className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 mt-4 overflow-x-auto max-sm:hidden">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="org-sand text-foreground-secondary">
              <tr>
                <th scope="col" className={`${th} text-start`}>{t('billing.invoices.col.number')}</th>
                <th scope="col" className={`${th} text-start`}>{t('billing.invoices.col.date')}</th>
                <th scope="col" className={`${th} text-start`}>{t('billing.invoices.col.for')}</th>
                <th scope="col" className={`${th} text-end`}>{t('billing.invoices.col.total')}</th>
                <th scope="col" className={th}><span className="sr-only">{t('billing.invoices.view')}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map((r, i) => (
                <Rise as="tr" key={r.id} i={i}>
                  <td className="whitespace-nowrap px-6 py-2.5 font-mono text-xs text-foreground">{number(r)}</td>
                  <td className="whitespace-nowrap px-6 py-2.5 text-foreground-secondary">{day(r.issued_at)}</td>
                  <td className="px-6 py-2.5 text-foreground-secondary">{KIND[r.kind] ? t(KIND[r.kind]) : r.kind}</td>
                  <td className="whitespace-nowrap px-6 py-2.5 text-end font-semibold tabular-nums text-foreground">{total(r)}</td>
                  <td className="px-6 py-2.5 text-end">
                    {r.view_url && <a href={r.view_url} target="_blank" rel="noreferrer" className="ecom-focus rounded ecom-accent-text font-semibold underline">{t('billing.invoices.view')}</a>}
                  </td>
                </Rise>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  )
}
