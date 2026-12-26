'use client'

import Link from '../EcomLink'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Segmented } from '../_ui'
import { CountUp, Stagger, StaggerItem } from '../_ui/motion'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { Usd, UsdSwitch } from './UsdPrices'

type Interval = 'monthly' | 'yearly'
interface Plan {
  slug: string
  name: string
  tier: number
}

const gstPercent = (rate = 0.18) => `${Math.round(rate * 100)}%`
const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: 0 })
const SOFT_WHITE = { color: 'rgb(255 255 255 / 0.78)' }

// i18n-keys: controller.ecom.pricing.blurb.*
const BLURBS = new Set(['basic', 'growth', 'pro', 'enterprise'])

/**
 * Plans are a single subscription — servers and plan features in one price. `fromInr` is each plan's
 * floor price before GST at its minimum preset (none when prices can't be computed); the owner picks the size on sign-up.
 * Yearly is 10 months: the struck-through 12-month figure is computed from the same live floor.
 */
export default function PricingCards({ plans, fromInr, gstRate }: { plans: Plan[]; fromInr?: Record<string, number> | null; gstRate?: number }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const [interval, setInterval] = useState<Interval>('monthly')
  const ordered = [...plans].sort((a, b) => a.tier - b.tier)
  const yearly = interval === 'yearly'

  return (
    <>
      {/* Interval toggle */}
      <div className="flex flex-col items-center mb-8 sm:mb-10">
        <Segmented<Interval> ariaLabel={t('pricing.intervalAria')} value={interval} onChange={setInterval}
          options={[{ value: 'monthly', label: t('pricing.monthly') }, { value: 'yearly', label: t('pricing.yearly'), count: <span className="px-2 py-0.5 rounded-full text-[10px] font-bold org-gold-soft org-gold-text">{t('pricing.saveTwoMonths')}</span> }]} />
        <UsdSwitch className="mt-4" />
      </div>

      {/* Plan cards */}
      <Stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-5 w-full pt-3">
        {ordered.map(p => {
          const featured = p.slug === 'growth'
          const floor = fromInr?.[p.slug]
          const price = floor == null ? null : yearly ? floor * 10 : floor
          const secondary = featured ? SOFT_WHITE : undefined

          return (
            <StaggerItem key={p.slug} className="flex min-w-0">
              <div
                className={`ecom-lift relative min-w-0 flex-1 rounded-3xl sm:rounded-[2rem] p-6 sm:p-7 flex flex-col ${featured ? 'org-burgundy-bg' : 'org-sand'}`}
              >
                {featured && (
                  <span className="org-gold-soft absolute -top-3 start-6 sm:start-7 px-3 py-1 rounded-full text-xs font-bold text-foreground shadow-sm">
                    {t('pricing.mostPopular')}
                  </span>
                )}
                <div className="font-display font-black text-2xl">{p.name}</div>

                {/* Price display */}
                <div className="mt-2">
                  {price == null ? (
                    <div className="font-display font-black text-2xl mt-3">{t('pricing.sizedAtSignup')}</div>
                  ) : (
                    <>
                      <AnimatePresence initial={false}>
                        {yearly && (
                          <motion.div
                            key="was"
                            initial={reduce ? false : { opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                            transition={{ duration: reduce ? 0 : 0.3 }}
                            className="overflow-hidden text-sm"
                            style={secondary}
                          >
                            <span className="sr-only">{t('pricing.wasPrice', { price: inr(floor! * 12) })}</span>
                            <span aria-hidden className="line-through tabular-nums">{inr(floor! * 12)}</span>
                          </motion.div>
                        )}
                      </AnimatePresence>
                      <div className="flex flex-wrap items-end gap-x-1">
                        <span className="text-xs mb-2 text-foreground-muted" style={secondary}>{t('pricing.from')}</span>
                        <CountUp value={price} format="inr" className="font-display font-black text-4xl" />
                        <span className="text-sm font-normal mb-1 text-foreground-muted" style={secondary}>
                          {yearly ? t('pricing.perYearGst') : t('pricing.perMonthGst')}
                        </span>
                        <Usd inr={price} className="basis-full text-sm text-foreground-muted" style={secondary} />
                      </div>
                    </>
                  )}
                  {yearly && (
                    <div className={`text-xs font-semibold mt-0.5 ${featured ? '' : 'org-sage-text'}`} style={featured ? { color: 'var(--org-gold-soft)' } : undefined}>
                      {t('pricing.twelveForTen')}
                    </div>
                  )}
                  <div className="text-xs mt-1 text-foreground-secondary" style={secondary}>
                    {t('pricing.oneSubscription', { gst: gstPercent(gstRate) })}
                  </div>
                </div>

                <p className="text-sm mt-3 flex-1 text-foreground-secondary" style={secondary}>{BLURBS.has(p.slug) ? t(`pricing.blurb.${p.slug}`) : null}</p>

                <Link
                  href={`/signup?plan=${p.slug}&interval=${interval}`}
                  className={`ecom-sheen mt-6 min-h-[44px] max-md:min-h-control flex items-center justify-center text-center px-4 py-2.5 max-md:py-2 rounded-full text-sm font-display font-bold transition-colors ${featured ? 'bg-surface-elevated text-foreground' : 'ecom-accent-bg text-white'}`}
                >
                  {t('pricing.choose', { plan: p.name })}
                </Link>
              </div>
            </StaggerItem>
          )
        })}
      </Stagger>

      {/* Yearly savings callout */}
      {yearly && (
        <p className="text-center text-sm text-foreground-muted mt-6">
          {t('pricing.billedAnnually')}
        </p>
      )}
    </>
  )
}
