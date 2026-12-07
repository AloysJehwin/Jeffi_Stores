import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { Period } from '@/lib/overview/period'
import { profitHref } from './palette'

const link = 'font-medium text-accent-600 hover:text-accent-500'

/** One store's view: which store, the way back to all stores, and its billing and details pages. */
export function StoreScope({ id, name, period }: { id: string; name: string | null; period: Period }) {
  const t = useTranslations('controller.console')
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-muted">
      <span className="min-w-0 break-words">
        {t.rich('profitability.scope.showing', { name: name ?? t('profitability.scope.unknownStore'), b: c => <span className="font-semibold text-foreground">{c}</span> })}
      </span>
      <Link href={profitHref(period, null)} className={link}>
        {t('billing.allStores')}
      </Link>
      <Link href={`/billing/${id}`} className={link}>
        {t('profitability.scope.storeBilling')}
      </Link>
      <Link href={`/tenants/${id}`} className={link}>
        {t('profitability.scope.storeDetails')}
      </Link>
    </p>
  )
}
