'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Segmented } from '../_ui'

type Interval = 'monthly' | 'yearly'
interface Plan {
  slug: string
  name: string
  tier: number
}

const gstPercent = (rate = 0.18) => `${Math.round(rate * 100)}%`

// i18n-keys: controller.ecom.pricing.blurb.*
const BLURBS = new Set(['basic', 'growth', 'pro', 'enterprise'])

/**
 * Plans are a single subscription — servers and plan features in one price. `fromInr` is each plan's
 * floor price before GST at its minimum preset (none when prices can't be computed); the owner picks the size on sign-up.
 */
export default function PricingCards({ plans, fromInr, gstRate }: { plans: Plan[]; fromInr?: Record<string, number> | null; gstRate?: number }) {
  const t = useTranslations('controller.ecom')
  const [interval, setInterval] = useState<Interval>('monthly')
  const ordered = [...plans].sort((a, b) => a.tier - b.tier)

  return (
    <>
      {/* Interval toggle */}
      <div className="flex justify-center mb-8 sm:mb-10">
        <Segmented<Interval> ariaLabel={t('pricing.intervalAria')} value={interval} onChange={setInterval}
          options={[{ value: 'monthly', label: t('pricing.monthly') }, { value: 'yearly', label: t('pricing.yearly'), count: <span className="px-2 py-0.5 rounded-full text-[10px] font-bold org-sage org-sage-text">{t('pricing.saveTwoMonths')}</span> }]} />
      </div>

      {/* Plan cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-5 w-full">
        {ordered.map(p => {
          const featured = p.slug === 'growth'
          const floor = fromInr?.[p.slug]
          const price = floor == null ? null : interval === 'yearly' ? floor * 10 : floor

          return (
            <div
              key={p.slug}
              className={`relative min-w-0 rounded-3xl sm:rounded-[2rem] p-6 sm:p-7 flex flex-col ${featured ? 'org-peach' : 'org-sand'}`}
            >
              {featured && (
                <span className="ecom-accent-bg absolute -top-3 left-6 sm:left-7 px-3 py-1 rounded-full text-white text-xs font-bold">
                  {t('pricing.mostPopular')}
                </span>
              )}
              <div className="font-display font-black text-2xl">{p.name}</div>

              {/* Price display */}
              <div className="mt-2">
                {price == null ? (
                  <div className="font-display font-black text-2xl mt-3">{t('pricing.sizedAtSignup')}</div>
                ) : (
                  <div className="flex flex-wrap items-end gap-x-1">
                    <span className="text-xs text-foreground-muted mb-2">{t('pricing.from')}</span>
                    <span className="font-display font-black text-4xl">₹{Math.round(price).toLocaleString('en-IN')}</span>
                    <span className="text-sm text-foreground-muted font-normal mb-1">
                      {interval === 'yearly' ? t('pricing.perYearGst') : t('pricing.perMonthGst')}
                    </span>
                  </div>
                )}
                {interval === 'yearly' && (
                  <div className="text-xs org-sage-text font-semibold mt-0.5">
                    {t('pricing.twelveForTen')}
                  </div>
                )}
                <div className="text-xs text-foreground-secondary mt-1">
                  {t('pricing.oneSubscription', { gst: gstPercent(gstRate) })}
                </div>
              </div>

              <p className="text-sm text-foreground-secondary mt-3 flex-1">{BLURBS.has(p.slug) ? t(`pricing.blurb.${p.slug}`) : null}</p>

              <Link
                href={`/signup?plan=${p.slug}&interval=${interval}`}
                className={`mt-6 text-center px-4 py-3 sm:py-2.5 rounded-full text-sm font-display font-bold transition-colors ${featured ? 'ecom-accent-bg text-white' : 'bg-surface-elevated text-foreground hover:bg-surface'}`}
              >
                {t('pricing.choose', { plan: p.name })}
              </Link>
            </div>
          )
        })}
      </div>

      {/* Yearly savings callout */}
      {interval === 'yearly' && (
        <p className="text-center text-sm text-foreground-muted mt-6">
          {t('pricing.billedAnnually')}
        </p>
      )}
    </>
  )
}
