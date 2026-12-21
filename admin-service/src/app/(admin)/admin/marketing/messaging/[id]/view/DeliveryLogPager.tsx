'use client'

import { useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { EMBEDDED_PAGE_SIZE, Pager } from '@/components/admin/kit/pager'
import { useHoldListBusy } from '@/components/admin/kit/list-busy'

/** ‹ › for the delivery log: ?logPage swaps in that page of rows from the server. */
export default function DeliveryLogPager({ page, total }: { page: number; total: number }) {
  const t = useTranslations('admin.marketing')
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const [paging, startPaging] = useTransition()
  // The log's rows (a ListBusy on the page) dim until the next page lands.
  useHoldListBusy(paging)
  const setPage = (p: number) => {
    const q = new URLSearchParams(sp.toString())
    if (p > 1) q.set('logPage', String(p))
    else q.delete('logPage')
    startPaging(() => router.replace(`${pathname}${q.size ? `?${q}` : ''}`, { scroll: false }))
  }
  return (
    <Pager
      className="px-4 pb-3 sm:px-5"
      noun={t('messaging.view.deliveries')}
      control={{ page, pageSize: EMBEDDED_PAGE_SIZE, total, hasNext: page * EMBEDDED_PAGE_SIZE < total, loading: paging, setPage }}
    />
  )
}
