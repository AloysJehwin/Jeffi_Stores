'use client'

import Link from '../EcomLink'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Segmented } from '../_ui'
import { Stagger, StaggerItem } from '../_ui/motion'
import { Usd, UsdSwitch } from './UsdPrices'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import PriceSizes from './PriceSizes'
import { bookMoney, type Amount, type PlanPrice, type PlanPriceBook, type PriceInterval } from '@controller/lib/region/plan-price-book'

const SOFT_WHITE = { color: 'rgb(255 255 255 / 0.78)' }

// i18n-keys: controller.ecom.pricing.blurb.*
const BLURBS = new Set(['basic', 'growth', 'pro', 'enterprise'])

/**
 * The price under a plan's name, for the interval: "from", its smallest size; the tax in it on a line of its own.
 * `yearOffer`: the first yearly payment with the book's offer, made by the payment's own rule (pricing/page.tsx).
 */
export function PlanPriceLine({
  book,
  plan,
  interval,
  featured = false,
  yearOffer = null,
}: {
  book: PlanPriceBook
  plan: PlanPrice
  interval: PriceInterval
  featured?: boolean
  yearOffer?: number | null
}) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const yearly = interval === 'yearly'
  const money = (n: number) => bookMoney(book, n)
  const first = plan.sizes[0]
  const amount: Amount = yearly ? first.year : first.month
  const secondary = featured ? SOFT_WHITE : undefined
  const per = t(yearly ? (book.tax.shown ? 'pricing.book.perYearTax' : 'pricing.book.perYear') : book.tax.shown ? 'pricing.book.perMonthTax' : 'pricing.book.perMonth', { tax: book.tax.name ?? '' })
  const twelve = first.month.total * 12
  // A month's offer price means nothing on a yearly payment: there it is the first year's, or no line.
  const offerLine =
    !first.offer || !book.offer
      ? null
      : yearly
        ? yearOffer == null
          ? null
          : t('pricing.book.offerYear', { price: money(yearOffer), code: book.offer.code })
        : t('pricing.book.offerPrice', { price: money(first.offer.month.total), months: first.offer.months, code: book.offer.code })

  return (
    <div className="mt-2" data-plan-price={plan.slug}>
      <AnimatePresence initial={false}>
        {yearly && twelve > amount.total && (
          <motion.div
            key="was"
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: reduce ? 0 : 0.3 }}
            className="overflow-hidden text-sm"
            style={secondary}
          >
            <span className="sr-only">{t('pricing.wasPrice', { price: money(twelve) })}</span>
            <span aria-hidden className="line-through tabular-nums">{money(twelve)}</span>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex flex-wrap items-end gap-x-1">
        <span className="mb-2 text-xs text-foreground-muted" style={secondary}>{t('pricing.from')}</span>
        <span className="font-display text-4xl font-black tabular-nums">{money(amount.total)}</span>
        <span className="mb-1 text-sm font-normal text-foreground-muted" style={secondary}>{per}</span>
        {book.currency === PLATFORM_CURRENCY && <Usd inr={amount.total} className="basis-full text-sm text-foreground-muted" style={secondary} />}
      </div>
      {book.tax.shown && amount.tax > 0 && (
        <div className="mt-0.5 text-xs tabular-nums text-foreground-secondary" style={secondary}>
          {t('pricing.book.taxLine', { net: money(amount.net), tax: money(amount.tax), name: book.tax.name ?? '' })}
        </div>
      )}
      {yearly && book.yearlyMonths < 12 && (
        <div className={`mt-0.5 text-xs font-semibold ${featured ? '' : 'org-sage-text'}`} style={featured ? { color: 'var(--org-gold-soft)' } : undefined}>
          {t('pricing.book.yearDeal', { months: book.yearlyMonths })}
        </div>
      )}
      {offerLine && (
        <div className="mt-1 text-xs font-semibold" style={featured ? { color: 'var(--org-gold-soft)' } : undefined} data-offer-line>
          {offerLine}
        </div>
      )}
    </div>
  )
}

/** The plans on sale in the book's country, monthly or yearly, and below them every size each plan offers. */
export default function PricingCards({ book, yearOffers = {} }: { book: PlanPriceBook; yearOffers?: Record<string, number> }) {
  const t = useTranslations('controller.ecom')
  const [interval, setInterval] = useState<PriceInterval>('monthly')
  const yearly = interval === 'yearly'
  const saved = 12 - book.yearlyMonths

  return (
    <>
      <div className="mb-6 flex flex-col items-center sm:mb-10">
        <Segmented<PriceInterval>
          ariaLabel={t('pricing.intervalAria')}
          value={interval}
          onChange={setInterval}
          options={[
            { value: 'monthly', label: t('pricing.monthly') },
            {
              value: 'yearly',
              label: t('pricing.yearly'),
              count: saved > 0 ? <span className="rounded-full px-2 py-0.5 text-[11px] font-bold org-gold-soft org-gold-text md:text-[10px]">{t('pricing.book.saveMonths', { count: saved })}</span> : undefined,
            },
          ]}
        />
        {book.currency === PLATFORM_CURRENCY && <UsdSwitch className="mt-4" />}
      </div>

      <Stagger className="grid w-full grid-cols-1 gap-6 pt-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
        {book.plans.map(p => {
          const featured = p.slug === 'growth'
          const secondary = featured ? SOFT_WHITE : undefined
          return (
            <StaggerItem key={p.slug} className="flex min-w-0">
              <div className={`ecom-lift relative flex min-w-0 flex-1 flex-col rounded-3xl p-6 sm:p-7 ${featured ? 'org-burgundy-bg' : 'org-sand'}`}>
                {featured && (
                  <span className="org-gold-soft absolute -top-3 start-6 rounded-full px-3 py-1 text-xs font-bold text-foreground shadow-sm sm:start-7">
                    {t('pricing.mostPopular')}
                  </span>
                )}
                <div className="font-display text-2xl font-black">{p.name}</div>
                <PlanPriceLine book={book} plan={p} interval={interval} featured={featured} yearOffer={yearOffers[p.slug] ?? null} />
                <div className="mt-1 text-xs text-foreground-secondary" style={secondary}>
                  {book.tax.shown ? t('pricing.book.oneSubscriptionTax', { tax: book.tax.name ?? '' }) : t('pricing.book.oneSubscription')}
                </div>
                <p className="mt-3 flex-1 text-sm text-foreground-secondary" style={secondary}>{BLURBS.has(p.slug) ? t(`pricing.blurb.${p.slug}`) : null}</p>
                <Link
                  href={`/signup?plan=${p.slug}&interval=${interval}`}
                  className={`ecom-sheen mt-6 flex min-h-[44px] items-center justify-center rounded-full px-4 py-2.5 text-center font-display text-sm font-bold transition-colors max-md:min-h-control max-md:py-2 ${featured ? 'bg-surface-elevated text-foreground' : 'ecom-accent-bg text-white'}`}
                >
                  {t('pricing.choose', { plan: p.name })}
                </Link>
              </div>
            </StaggerItem>
          )
        })}
      </Stagger>

      {yearly && <p className="mt-6 text-center text-sm text-foreground-muted">{t('pricing.billedAnnually')}</p>}

      <PriceSizes book={book} interval={interval} />
    </>
  )
}
