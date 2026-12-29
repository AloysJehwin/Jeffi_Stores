'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate } from '@jeffi/i18n'
import { ArrowRight, Check, Loader2, Store } from 'lucide-react'
import type { ShowcaseConsoleState, StorePlanOffer } from '@controller/lib/showcase/state'
import { hostingView } from '@controller/lib/showcase/hosting'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { bookMoney } from '@controller/lib/region/plan-price-book'

const btn = 'inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-2 max-md:min-h-control text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50'

/** A store plan picked here opens the store application on it (onboard/page.tsx pickedPlan). */
export const storeOnboardHref = (planSlug: string) => `/onboard?mode=add-store&plan=${encodeURIComponent(planSlug)}`

/**
 * A site whose trial ended, whose hosting lapsed or whose subscription halted: keep it as a Showcase, or move up to an
 * online store. `plans` is null once the owner has a store (then only Keep shows).
 */
export default function KeepOnline({
  site,
  plans,
  tenantSlug,
  onKeep,
  busy,
}: {
  site: ShowcaseConsoleState
  plans: StorePlanOffer[] | null
  tenantSlug: string
  /** Puts the site on the subscription (the hosting route's resume/autopay); a halted subscription is paid on Billing instead. */
  onKeep: () => void
  busy: boolean
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const view = hostingView(site)
  const halted = view.kind === 'halted'
  const offline = site.status === 'paused'
  const title = halted ? t('keepOnline.titleHalted') : site.lineStatus === 'trial' ? t('keepOnline.titleTrial') : t('keepOnline.titleLapsed')
  const lead = halted
    ? site.graceUntil
      ? t('keepOnline.payBy', { host: site.host, date: formatDate(site.graceUntil, locale, { day: 'numeric', month: 'short', year: 'numeric' }, TIME_ZONE) })
      : t('keepOnline.pay', { host: site.host })
    : offline
      ? t('keepOnline.offline', { host: site.host })
      : t('keepOnline.soon', { host: site.host })
  // What its workspace pays, in its currency: the amount the checkout asks.
  const monthly = t('keepOnline.perMonth', { price: site.price?.text ?? formatPlatformMoney(site.priceInr, { fractionDigits: Number.isInteger(site.priceInr) ? 0 : 2 }) })
  const billingHref = `/dashboard/billing?tenant=${encodeURIComponent(tenantSlug)}`

  return (
    <section aria-labelledby="keep-online-title" className="rounded-2xl border border-border-default bg-surface-elevated p-5 sm:p-6">
      <h2 id="keep-online-title" className="font-display text-xl font-black text-foreground">
        {title}
      </h2>
      <p className="mt-1 text-sm text-foreground-secondary">{lead} {t('keepOnline.choose')}</p>

      <div className={`mt-5 grid gap-4 ${plans?.length ? 'md:grid-cols-2' : ''}`}>
        <div className="flex flex-col rounded-xl border border-border-default p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-foreground">{t('keepOnline.keep')}</h3>
          <p className="mt-1 font-display text-2xl font-black text-foreground">{monthly}</p>
          <ul className="mt-3 flex-1 space-y-2 text-sm text-foreground-secondary">
            {[t('keepOnline.bulletStays'), t('keepOnline.bulletAutopay'), t('keepOnline.bulletStop')].map(p => (
              <li key={p} className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
                {p}
              </li>
            ))}
          </ul>
          {halted ? (
            <Link href={billingHref} className={`${btn} ecom-accent-bg mt-4 text-white`}>
              {t('keepOnline.payOnBilling')}
            </Link>
          ) : (
            <button type="button" onClick={onKeep} disabled={busy} className={`${btn} ecom-accent-bg mt-4 text-white`}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('keepOnline.keepFor', { price: monthly })}
            </button>
          )}
        </div>

        {!!plans?.length && (
          <div className="flex flex-col rounded-xl border border-border-default p-4 sm:p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Store className="h-4 w-4 text-foreground-muted" aria-hidden /> {t('keepOnline.upgrade')}
            </h3>
            <p className="mt-1 text-sm text-foreground-secondary">{t('keepOnline.upgradeBody')}</p>
            <ul className="mt-3 space-y-2">
              {plans.map(p => (
                <li key={p.slug}>
                  <Link
                    href={storeOnboardHref(p.slug)}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border-default px-3.5 py-2.5 max-md:min-h-control text-sm transition-colors hover:bg-surface-secondary"
                  >
                    <span className="min-w-0 font-semibold text-foreground">{p.name}</span>
                    <span className="flex shrink-0 items-center gap-1.5 text-foreground-secondary">
                      {t('keepOnline.perMonth', { price: bookMoney(p, p.price, locale) })} <ArrowRight className="h-4 w-4" aria-hidden />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
