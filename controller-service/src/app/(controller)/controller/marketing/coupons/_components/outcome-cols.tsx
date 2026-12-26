'use client'

import { useTranslations } from 'next-intl'
import { Badge, type Col, type Tone } from '@/components/admin/kit'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'
import { useGives, useRupees } from './shared'

const DAY = 86_400_000
const TONES: Record<'open' | 'held' | 'used' | 'over', Tone> = { open: 'blue', held: 'amber', used: 'green', over: 'muted' }

interface Taken {
  usableUntil: string | null
  discountInr: number
}
/** One thing a taken coupon gives; without `benefit` only its state is shown. */
interface Use {
  state: 'open' | 'held' | 'used'
  benefit?: CouponBenefit
}

/** The columns of a taken coupon: what became of it, the discount, the days left. */
export function useOutcomeCols<T extends Taken>(uses: (x: T) => Use[]): Col<T>[] {
  const t = useTranslations('controller.console')
  const rupees = useRupees()
  const gives = useGives()
  const left = (x: T) => (x.usableUntil ? Math.ceil((Date.parse(x.usableUntil) - Date.now()) / DAY) : Infinity)
  const leftWords = (x: T) => {
    if (uses(x).every(u => u.state === 'used')) return '—'
    const n = left(x)
    return n === Infinity ? t('coupons.view.noLimit') : t('coupons.view.days', { count: Math.max(0, n) })
  }
  return [
    {
      key: 'uses',
      label: t('coupons.takers.uses'),
      wrap: true,
      // i18n-keys: controller.console.coupons.uses.*
      render: x => (
        <span className="flex flex-col items-start gap-1">
          {uses(x).map(({ state: s, benefit }, i) => {
            const state = s === 'open' && left(x) <= 0 ? 'over' : s
            return (
              <span key={i} className="flex flex-wrap items-center gap-1.5">
                <Badge tone={TONES[state]}>{t(`coupons.uses.${state}`)}</Badge>
                {benefit && <span className="text-xs text-foreground-muted">{gives(benefit)}</span>}
              </span>
            )
          })}
        </span>
      ),
    },
    { key: 'discount', label: t('coupons.takers.saved'), num: true, sort: x => x.discountInr, render: x => rupees(x.discountInr) },
    { key: 'left', label: t('coupons.takers.daysLeft'), num: true, sort: left, render: leftWords },
  ]
}
