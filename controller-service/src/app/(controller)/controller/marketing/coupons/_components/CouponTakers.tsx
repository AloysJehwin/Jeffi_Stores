'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Badge, Card, CardTable, count, type Col, type Tone } from '@/components/admin/kit'
import { dateIN } from '@controller/components/admin/ecom/cells'
import type { AdminCoupon, CouponTaker } from '@controller/lib/platform-coupons/admin'
import { useGives, useRupees } from './shared'

const DAY = 86_400_000
const TONES: Record<'open' | 'held' | 'used' | 'over', Tone> = { open: 'blue', held: 'amber', used: 'green', over: 'muted' }

/** Who took a coupon, and what became of each thing it gives. */
export default function CouponTakers({ coupon, takers }: { coupon: AdminCoupon; takers: CouponTaker[] }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const rupees = useRupees()
  const gives = useGives()

  const left = (x: CouponTaker) => (x.usableUntil ? Math.ceil((Date.parse(x.usableUntil) - Date.now()) / DAY) : Infinity)
  const daysLeft = (x: CouponTaker) => {
    const n = left(x)
    if (x.states.every(s => s === 'used')) return '—'
    return n === Infinity ? t('coupons.view.noLimit') : t('coupons.view.days', { count: Math.max(0, n) })
  }

  const cols: Col<CouponTaker>[] = [
    {
      key: 'owner',
      label: t('coupons.takers.owner'),
      sort: x => (x.owner.name || x.owner.email).toLowerCase(),
      render: x => (
        <span className="flex min-w-0 flex-col md:max-w-[16rem]">
          <span className="truncate text-foreground" title={x.owner.name || x.owner.email}>{x.owner.name || x.owner.email}</span>
          {x.owner.name && <span className="truncate text-xs font-normal text-foreground-muted" title={x.owner.email}>{x.owner.email}</span>}
        </span>
      ),
    },
    {
      key: 'store',
      label: t('tables.columns.store'),
      wrap: true,
      sort: x => x.store?.name.toLowerCase() ?? '',
      render: x => (x.store ? <Link href={`/tenants/${x.store.id}`} className="text-foreground hover:text-accent-600 max-md:relative max-md:hit-44">{x.store.name}</Link> : '—'),
    },
    {
      key: 'taken',
      label: t('coupons.list.taken'),
      sort: x => x.takenAt,
      sortType: 'date',
      // i18n-keys: controller.console.coupons.sources.*
      render: x => (
        <>
          {dateIN(x.takenAt, locale)}
          <span className="block text-xs text-foreground-muted">{t(`coupons.sources.${x.source}`)}</span>
        </>
      ),
    },
    {
      key: 'uses',
      label: t('coupons.takers.uses'),
      wrap: true,
      // i18n-keys: controller.console.coupons.uses.*
      render: x => (
        <span className="flex flex-col items-start gap-1">
          {x.states.map((s, i) => {
            const state = s === 'open' && left(x) <= 0 ? 'over' : s
            return (
              <span key={i} className="flex flex-wrap items-center gap-1.5">
                <Badge tone={TONES[state]}>{t(`coupons.uses.${state}`)}</Badge>
                {x.states.length > 1 && <span className="text-xs text-foreground-muted">{gives(coupon.benefits[i])}</span>}
              </span>
            )
          })}
        </span>
      ),
    },
    { key: 'discount', label: t('coupons.takers.saved'), num: true, sort: x => x.discountInr, render: x => rupees(x.discountInr) },
    { key: 'left', label: t('coupons.takers.daysLeft'), num: true, sort: left, render: daysLeft },
  ]

  return (
    <Card title={t('coupons.takers.title')} hint={coupon.taken > takers.length ? t('coupons.takers.newest', { shown: count(takers.length), total: count(coupon.taken) }) : undefined}>
      <CardTable rows={takers} cols={cols} rowKey={x => x.claimId} empty={t('coupons.takers.empty')} noun={t('coupons.takers.noun')} />
    </Card>
  )
}
