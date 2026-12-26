'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { CardTable, type Col } from '@/components/admin/kit'
import { HOME } from '@controller/app/(controller)/controller/marketing/coupons/_components/shared'
import { useOutcomeCols } from '@controller/app/(controller)/controller/marketing/coupons/_components/outcome-cols'
import type { StoreCoupon } from '@controller/lib/platform-coupons/admin'
import { dateIN } from '../cells'

/** The platform's coupons a store's owner took, and what became of them. */
export default function StoreCoupons({ coupons }: { coupons: StoreCoupon[] }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const outcome = useOutcomeCols<StoreCoupon>(x => x.benefits)
  const cols: Col<StoreCoupon>[] = [
    {
      key: 'code',
      label: t('coupons.list.coupon'),
      sort: x => x.code,
      render: x => <Link href={`${HOME}/${x.couponId}`} dir="ltr" className="font-mono text-foreground hover:text-accent-600 max-md:relative max-md:hit-44">{x.code}</Link>,
    },
    { key: 'taken', label: t('coupons.list.taken'), sort: x => x.takenAt, sortType: 'date', render: x => dateIN(x.takenAt, locale) },
    ...outcome,
  ]
  return <CardTable rows={coupons} cols={cols} rowKey={x => x.claimId} noun={t('coupons.noun')} />
}
