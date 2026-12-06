import type { ReactNode } from 'react'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { intlTag } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { migrationQuote } from '@controller/lib/billing/migrate'
import { sameLine, upiNeedsApproval } from '@controller/lib/billing/lines'
import PageHeader from '../../_components/PageHeader'
import { Card } from '../../_components/Card'
import SubscribeClient from './SubscribeClient'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('billing.subscribe.title') }
}

const fmtDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

// The switch from wallet-paid add-ons and Showcase sites to the workspace's subscription (migrate.ts).
export default async function SubscribePage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantSlug } = await searchParams
  const { tenant } = await loadOwnerContext({ tenantSlug })
  const q = await migrationQuote(tenant.id).catch(() => null)
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const header = <PageHeader eyebrow={t('billing.eyebrow')} title={t('billing.subscribe.title')} description={t('billing.subscribe.description')} />
  const billing = `/dashboard/billing?tenant=${encodeURIComponent(tenant.slug)}`
  const back = (
    <Link href={billing} className="text-sm font-semibold ecom-accent-text hover:underline">
      {t('billing.subscribe.back')}
    </Link>
  )

  if (!q || !q.legacy.length) {
    return (
      <>
        {header}
        <Card>
          <p className="text-sm text-foreground-secondary mb-4">
            {q ? t('billing.subscribe.nothing') : t('billing.subscribe.loadFailed')}
          </p>
          {back}
        </Card>
      </>
    )
  }

  const { quote, creditInr, deadline, legacy } = q
  const yearly = quote.interval === 'yearly'
  const price = t(yearly ? 'billing.priceYr' : 'billing.priceMo', { amount: rupees(quote.cyclePaise) })
  let due: string
  if (quote.upfrontPaise > 0 && quote.startAt) due = t('billing.subscribe.dueUpfront', { upfront: rupees(quote.upfrontPaise), price, date: fmtDate(quote.startAt, locale) })
  else if (quote.startAt) due = t('billing.subscribe.dueFrom', { price, date: fmtDate(quote.startAt, locale) })
  else due = t(yearly ? 'billing.subscribe.dueYearly' : 'billing.subscribe.dueMonthly', { amount: rupees(quote.cyclePaise) })
  const strong = (chunks: ReactNode) => <span className="font-medium text-foreground">{chunks}</span>

  return (
    <>
      {header}
      <div className="space-y-6">
        {deadline && (
          <div className="rounded-2xl org-peach px-5 py-3 text-sm">
            {t.rich('billing.subscribe.deadline', { date: fmtDate(deadline, locale), strong: chunks => <strong>{chunks}</strong> })}
          </div>
        )}
        <Card title={t('billing.subscribe.onSubscription')}>
          <ul className="divide-y divide-border-default border-b border-border-default">
            {quote.lines.map(l => (
              <li key={`${l.kind}:${l.ref}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                <span className="min-w-0 flex-1 text-sm font-medium text-foreground break-words">{l.label}</span>
                {legacy.some(x => sameLine(x, l)) && (
                  <span className="inline-flex items-center rounded-full bg-surface-secondary px-2.5 py-0.5 text-xs font-medium text-foreground-muted">{t('billing.subscribe.moving')}</span>
                )}
                <span className="min-w-[5.5rem] text-right text-sm font-semibold tabular-nums text-foreground">
                  {l.amountPaise === 0 ? t('billing.subscribe.included') : t('billing.priceMo', { amount: rupees(l.amountPaise) })}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-baseline justify-between gap-2 pt-3 text-sm">
            <span className="text-foreground-muted">{t('billing.monthlyTotal')}</span>
            <span className="font-semibold text-foreground tabular-nums">
              {t('billing.priceMo', { amount: rupees(quote.monthlyPaise) })}
              {yearly && <span className="font-normal text-foreground-muted"> · {t('billing.billedYear', { amount: rupees(quote.cyclePaise) })}</span>}
            </span>
          </div>
        </Card>
        <Card title={t('billing.subscribe.how')}>
          <ul className="space-y-3 text-sm text-foreground-secondary">
            <li>{t.rich('billing.subscribe.youPay', { due, b: strong })}</li>
            {creditInr > 0 && (
              <li>{t.rich('billing.subscribe.credit', { amount: inr(creditInr), b: strong })}</li>
            )}
            <li>{t.rich(upiNeedsApproval(quote.cyclePaise) ? 'billing.subscribe.paymentAbove' : 'billing.subscribe.payment', { b: strong })}</li>
            <li>{t.rich('billing.subscribe.walletUsage', { b: strong })}</li>
          </ul>
        </Card>
        <div className="flex flex-wrap items-center gap-4">
          <SubscribeClient tenantSlug={tenant.slug} />
          {back}
        </div>
      </div>
    </>
  )
}
