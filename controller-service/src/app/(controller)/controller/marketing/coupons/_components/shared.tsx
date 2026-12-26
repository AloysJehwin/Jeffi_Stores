'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, count, type Tone } from '@/components/admin/kit'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import type { CouponState } from '@controller/lib/platform-coupons/schema'
import { benefitWords } from '@controller/lib/platform-coupons/terms'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'

export const API = '/api/controller/marketing/coupons'
export const HOME = '/marketing/coupons'

/** Two fields side by side where the form is wide enough: from lg its preview stands beside it. */
export const pairCls = 'grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'

/** Whole rupees, as the portal writes them. */
export function useRupees(): (inr: number) => string {
  const money = usePlatformMoney()
  return useCallback((inr: number) => money(inr, { fractionDigits: 0 }), [money])
}

// i18n-keys: controller.console.coupons.gives.*
/** What a benefit gives, in words for staff. */
export function useGives(): (b: CouponBenefit) => string {
  const t = useTranslations('controller.console')
  const rupees = useRupees()
  return b => {
    const { key, values } = benefitWords(b, rupees)
    return t(`coupons.gives.${key}`, values)
  }
}

export const STATE_TONES: Record<CouponState, Tone> = { active: 'green', notStarted: 'blue', paused: 'amber', allTaken: 'muted', runOut: 'muted', ended: 'muted' }

// i18n-keys: controller.console.coupons.states.*
export function StateBadge({ state }: { state: CouponState }) {
  const t = useTranslations('controller.console')
  return <Badge tone={STATE_TONES[state]}>{t(`coupons.states.${state}`)}</Badge>
}

/** "12 of 50", or "12" without a limit. */
export function useTakenOf(): (c: { taken: number; maxClaims: number | null }) => string {
  const t = useTranslations('controller.console')
  return c => (c.maxClaims == null ? count(c.taken) : t('coupons.list.takenOf', { taken: count(c.taken), max: count(c.maxClaims) }))
}
