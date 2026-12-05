import { useTranslations } from 'next-intl'

export default function SubscriptionOrderBadge({
  subscriptionId,
  cycle,
  className = '',
}: {
  subscriptionId?: string | null
  cycle?: number | null
  className?: string
}) {
  const t = useTranslations('admin.commerce')
  if (!subscriptionId) return null
  return (
    <span
      className={`inline-block px-1.5 py-0.5 text-[11px] font-medium rounded bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 whitespace-nowrap ${className}`}
    >
      {cycle ? t('subscriptionBadge.withCycle', { cycle }) : t('subscriptionBadge.label')}
    </span>
  )
}
