import type { useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { HostingKind } from '@controller/lib/showcase/hosting'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import { SHOWCASE_PRICE_INR } from '@/lib/showcase/types'

// The console's words for a site's dates, price and hosting (hostingView()'s English, by kind). `t` is 'controller.ecom'.

type T = ReturnType<typeof useTranslations>

/** A day. Hosting dates are Jeffi's billing and read on Indian time, like the billing page; a site's own dates pass the store's zone. */
export const showcaseDay = (iso: string, locale: string, zone: string = TIME_ZONE) =>
  formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, zone)

export const showcasePrice = (inr: number = SHOWCASE_PRICE_INR) => formatPlatformMoney(inr, { fractionDigits: Number.isInteger(inr) ? 0 : 2 })

export function hostingText(t: T, locale: string, s: ShowcaseConsoleState, kind: HostingKind): { label: string; detail: string | null } {
  const day = (iso: string) => showcaseDay(iso, locale)
  switch (kind) {
    case 'draft':
      return { label: t('showcase.hosting.notPublished'), detail: null }
    case 'legacy':
      return { label: t('showcase.hosting.moveToSubscription'), detail: s.graceUntil ? t('showcase.hosting.offlineUnlessMoved', { date: day(s.graceUntil) }) : null }
    case 'halted':
      return { label: t('showcase.hosting.paymentFailed'), detail: s.graceUntil ? t('showcase.hosting.offlineUnlessPaid', { date: day(s.graceUntil) }) : t('showcase.hosting.payToKeep') }
    case 'lapsed':
      return {
        label: s.lineStatus === 'trial' ? t('showcase.hosting.trialEnded') : t('showcase.hosting.unpaid'),
        detail: s.status === 'paused' ? t('showcase.hosting.offlineUntilPaid') : null,
      }
    case 'approve': {
      const free = s.trialEndsAt ? t('showcase.hosting.freeUntil', { date: day(s.trialEndsAt) }) : t('showcase.hosting.free')
      return { label: s.free ? free : t('showcase.hosting.autopayNotApproved'), detail: t('showcase.hosting.approveToKeep') }
    }
    case 'ending':
      return { label: s.endsAt ? t('showcase.hosting.onlineUntil', { date: day(s.endsAt) }) : t('showcase.hosting.online'), detail: t('showcase.hosting.autopayOff') }
    case 'trial_autopay':
    case 'trial':
      return {
        label: s.trialEndsAt ? t('showcase.hosting.freeUntil', { date: day(s.trialEndsAt) }) : t('showcase.hosting.free'),
        detail: kind === 'trial' ? t('showcase.hosting.setUpToKeep') : t('showcase.hosting.autopaySetAfter', { price: showcasePrice(s.monthlyInr) }),
      }
    default:
      return {
        label: s.paidUntil ? t('showcase.hosting.paidUntil', { date: day(s.paidUntil) }) : t('showcase.hosting.paid'),
        detail: kind === 'active' ? t('showcase.hosting.autopayOn') : null,
      }
  }
}
