import Link from 'next/link'
import type { Period } from '@/lib/overview/period'
import { profitHref } from './palette'

const link = 'font-medium text-accent-600 hover:text-accent-500'

/** One store's view: which store, the way back to all stores, and its billing and details pages. */
export function StoreScope({ id, name, period }: { id: string; name: string | null; period: Period }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-muted">
      <span>
        Showing <span className="font-semibold text-foreground">{name ?? 'an unknown store'}</span>
      </span>
      <Link href={profitHref(period, null)} className={link}>
        All stores
      </Link>
      <Link href={`/billing/${id}`} className={link}>
        Store billing
      </Link>
      <Link href={`/tenants/${id}`} className={link}>
        Store details
      </Link>
    </p>
  )
}
