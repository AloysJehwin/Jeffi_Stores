'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Card, CardTable, count, type Col } from '@/components/admin/kit'
import { dateIN } from '@controller/components/admin/ecom/cells'
import type { AdminCoupon, CouponTaker } from '@controller/lib/platform-coupons/admin'
import { useOutcomeCols } from './outcome-cols'

/** Who took a coupon, and what became of each thing it gives. */
export default function CouponTakers({ coupon, takers }: { coupon: AdminCoupon; takers: CouponTaker[] }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const named = coupon.benefits.length > 1
  const outcome = useOutcomeCols<CouponTaker>(x => x.states.map((state, i) => ({ state, benefit: named ? coupon.benefits[i] : undefined })))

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
    ...outcome,
  ]

  return (
    <Card title={t('coupons.takers.title')} hint={coupon.taken > takers.length ? t('coupons.takers.newest', { shown: count(takers.length), total: count(coupon.taken) }) : undefined}>
      <CardTable rows={takers} cols={cols} rowKey={x => x.claimId} empty={t('coupons.takers.empty')} noun={t('coupons.takers.noun')} />
    </Card>
  )
}
