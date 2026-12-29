'use client'

import { useSearchParams, usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { useListNav } from '@/components/admin/kit/list-busy'

// URL-param filter bar for the ecom list pages. Status + plan (AdminSelect dropdowns)
// + a debounced search box. Writes to the query string; server pages read searchParams.
// `plans` comes from planSlugs() (the plans table); inactive plans stay listed since stores can still be on them.
export default function EcomFilters({
  showPlan = true,
  statusOptions,
  plans = [],
}: {
  showPlan?: boolean
  statusOptions?: { value: string; label: string }[]
  plans?: { slug: string; name: string; active?: boolean }[]
}) {
  const t = useTranslations('controller.console')
  const router = useListNav()
  const pathname = usePathname()
  const params = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString())
    if (value) next.set(key, value)
    else next.delete(key)
    router.push(`${pathname}?${next.toString()}`)
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if ((params.get('q') || '') !== q) setParam('q', q)
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const STATUS_OPTS = statusOptions ?? [
    { value: '', label: t('tenants.filters.allStatuses') },
    { value: 'review', label: t('tenants.filters.needsReview') },
    { value: 'pending_approval', label: t('tenants.status.pendingApproval') },
    { value: 'awaiting_payment', label: t('tenants.status.awaitingPayment') },
    { value: 'active', label: t('tenants.status.active') },
    { value: 'provisioning', label: t('tenants.status.provisioning') },
    { value: 'suspended', label: t('tenants.status.suspended') },
    { value: 'terminated', label: t('tenants.status.terminated') },
    { value: 'rejected', label: t('tenants.status.rejected') },
  ]
  const PLAN_OPTS = [
    { value: '', label: t('tenants.filters.allPlans') },
    ...plans.map(p => ({ value: p.slug, label: p.active === false ? t('tenants.filters.inactivePlan', { name: p.name }) : p.name })),
  ]

  return (
    <div
      className={`bg-surface-elevated rounded-xl border border-border-default p-3 sm:p-4 grid grid-cols-2 gap-3 items-end max-md:border-0 max-md:bg-transparent max-md:p-0 ${
        showPlan ? 'sm:grid-cols-[minmax(0,200px)_minmax(0,200px)_1fr]' : 'sm:grid-cols-[minmax(0,200px)_1fr]'
      }`}
    >
      <AdminSelect
        label={t('tenants.filters.status')}
        value={params.get('status') || ''}
        options={STATUS_OPTS}
        onChange={v => setParam('status', v)}
        sm
        className={showPlan ? 'min-w-0' : 'min-w-0 col-span-2 sm:col-span-1'}
      />
      {showPlan && (
        <AdminSelect
          label={t('tenants.filters.plan')}
          value={params.get('plan') || ''}
          options={PLAN_OPTS}
          onChange={v => setParam('plan', v)}
          sm
          className="min-w-0"
        />
      )}
      <div className="col-span-2 sm:col-span-1 min-w-0 max-md:order-first">
        <label className="block text-sm font-medium text-foreground-secondary mb-2 max-md:sr-only" htmlFor="ecom-list-search">
          {t('tenants.filters.search')}
        </label>
        <input
          id="ecom-list-search"
          type="search"
          enterKeyHint="search"
          className="w-full rounded-lg border border-border-default bg-surface-elevated px-3 h-control text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
          placeholder={t('tenants.filters.searchPlaceholder')}
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>
    </div>
  )
}
