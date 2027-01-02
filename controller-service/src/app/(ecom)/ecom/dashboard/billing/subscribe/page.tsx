import type { ReactNode } from 'react'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { INDIA_REGION, formatMoney, intlTag } from '@jeffi/i18n'
import { minorDigits } from '@jeffi/pricing'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { migrationQuote } from '@controller/lib/billing/migrate'
import { ownerWallet, shownInr } from '@controller/lib/billing/wallet-currency'
import { MANDATE_LIMIT_PAISE, sameLine, upiNeedsApproval } from '@controller/lib/billing/lines'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import MoneyHero, { HeroLabel, Money, heroFigure } from '../../wallet/MoneyHero'
import Rise from '../../wallet/Rise'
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
// In the smallest unit of the bill's currency (rupees, or the store's own); rupees read as before.
const rupees = (paise: number, currency = 'INR', locale = 'en') =>
  currency === 'INR' ? `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : formatMoney(paise / 10 ** minorDigits(currency), { currency, locale })
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

// The switch from wallet-paid add-ons and Showcase sites to the workspace's subscription (migrate.ts).
export default async function SubscribePage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantSlug } = await searchParams
  const { tenant } = await loadOwnerContext({ tenantSlug })
  const [q, { isIndia: india }, wallet] = await Promise.all([
    migrationQuote(tenant.id).catch(() => null),
    readTenantRegion(tenant.id).catch(() => INDIA_REGION),
    ownerWallet(tenant.id, 0).catch(() => null),
  ])
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const header = <PageHeader eyebrow={t('billing.eyebrow')} title={t('billing.subscribe.title')} description={t('billing.subscribe.description')} />
  const billing = `/dashboard/billing?tenant=${encodeURIComponent(tenant.slug)}`
  const back = (
    <Link href={billing} className="max-md:relative max-md:hit-44 text-sm font-semibold ecom-accent-text hover:underline">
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
  const cur = quote.currency ?? 'INR'
  const price = t(yearly ? 'billing.priceYr' : 'billing.priceMo', { amount: rupees(quote.cyclePaise, cur, locale) })
  let due: string
  if (quote.upfrontPaise > 0 && quote.startAt) due = t('billing.subscribe.dueUpfront', { upfront: rupees(quote.upfrontPaise, cur, locale), price, date: fmtDate(quote.startAt, locale) })
  else if (quote.startAt) due = t('billing.subscribe.dueFrom', { price, date: fmtDate(quote.startAt, locale) })
  else due = t(yearly ? 'billing.subscribe.dueYearly' : 'billing.subscribe.dueMonthly', { amount: rupees(quote.cyclePaise, cur, locale) })
  const strong = (chunks: ReactNode) => <span className="font-medium text-foreground">{chunks}</span>
  // The credit goes into the wallet: it reads as the Wallet page shows the wallet.
  const credit = wallet?.rate ? formatMoney(shownInr(creditInr, wallet.rate), { currency: wallet.rate.currency, locale }) : inr(creditInr)

  return (
    <>
      {header}
      <div className="space-y-6 max-md:space-y-4">
        {deadline && (
          <div className="rounded-2xl max-md:rounded-xl org-amber-soft px-5 py-3 text-sm text-foreground">
            {t.rich('billing.subscribe.deadline', { date: fmtDate(deadline, locale), strong: chunks => <strong>{chunks}</strong> })}
          </div>
        )}
        <MoneyHero>
          <HeroLabel>{india ? t('billing.monthlyTotal') : t('billing.monthlyTotalAbroad')}</HeroLabel>
          <p className={`mt-2 ${heroFigure}`}>{cur === 'INR' ? <Money value={quote.monthlyPaise / 100} whole /> : <bdi>{rupees(quote.monthlyPaise, cur, locale)}</bdi>}</p>
          {yearly && <p className="mt-2 text-sm text-foreground-muted">{t('billing.billedYear', { amount: rupees(quote.cyclePaise, cur, locale) })}</p>}
        </MoneyHero>
        <Card title={t('billing.subscribe.onSubscription')}>
          <ul className="-my-3 divide-y divide-border-default">
            {quote.lines.map((l, i) => (
              <Rise as="li" key={`${l.kind}:${l.ref}`} i={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                <span className="min-w-0 flex-1 basis-40 text-sm font-medium text-foreground break-words">{l.label}</span>
                {legacy.some(x => sameLine(x, l)) && (
                  <span className="org-amber-soft org-amber-text inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium">{t('billing.subscribe.moving')}</span>
                )}
                <span className="ms-auto min-w-[5.5rem] text-end text-sm font-semibold tabular-nums text-foreground">
                  {l.amountPaise === 0 ? t('billing.subscribe.included') : t('billing.priceMo', { amount: rupees(l.amountPaise, cur, locale) })}
                </span>
              </Rise>
            ))}
          </ul>
        </Card>
        <Card title={t('billing.subscribe.how')}>
          <ol className="space-y-4 text-sm text-foreground-secondary">
            {[
              t.rich('billing.subscribe.youPay', { due, b: strong }),
              creditInr > 0 ? t.rich('billing.subscribe.credit', { amount: credit, b: strong }) : null,
              india
                ? t.rich(upiNeedsApproval(quote.cyclePaise) ? 'billing.subscribe.paymentAbove' : 'billing.subscribe.payment', { limit: rupees(MANDATE_LIMIT_PAISE), b: strong })
                : t.rich('billing.subscribe.paymentAbroad', { b: strong }),
              t.rich('billing.subscribe.walletUsage', { b: strong }),
            ].filter(Boolean).map((step, i) => (
              <Rise as="li" key={i} i={i} className="flex gap-3">
                <span aria-hidden className="org-blush org-accent-text flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1">{step}</span>
              </Rise>
            ))}
          </ol>
        </Card>
        <div className="flex flex-wrap items-center gap-4">
          <SubscribeClient tenantSlug={tenant.slug} />
          {back}
        </div>
      </div>
    </>
  )
}
