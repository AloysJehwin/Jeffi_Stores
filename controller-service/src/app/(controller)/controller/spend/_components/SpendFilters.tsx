'use client'

import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { useListNav } from '@/components/admin/kit/list-busy'
import { SPEND_CATEGORIES } from '@controller/lib/overviews/tenant-spend-types'
import { categoryText } from './palette'

const STATUSES = ['active', 'provisioning', 'suspended', 'terminated'] as const

/** Status, category and a debounced search, kept in the query string with the period. */
// i18n-keys: controller.console.tenants.status.*
export default function SpendFilters() {
  const t = useTranslations('controller.console')
  const router = useListNav()
  const pathname = usePathname()
  const params = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString())
    if (value) next.set(key, value)
    else next.delete(key)
    const s = next.toString()
    router.push(`${pathname}${s ? `?${s}` : ''}`)
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if ((params.get('q') || '') !== q) setParam('q', q)
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const statusOpts = [{ value: '', label: t('tenants.filters.allStatuses') }, ...STATUSES.map(s => ({ value: s, label: t(`tenants.status.${s}`) }))]
  const categoryOpts = [{ value: '', label: t('spend.filters.allCategories') }, ...SPEND_CATEGORIES.map(c => ({ value: c, label: categoryText(t, c) }))]

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-3 sm:p-4 max-md:p-4 grid grid-cols-2 gap-3 items-end sm:grid-cols-[minmax(0,200px)_minmax(0,200px)_1fr]">
      <AdminSelect label={t('tenants.filters.status')} value={params.get('status') || ''} options={statusOpts} onChange={v => setParam('status', v)} sm className="min-w-0" />
      <AdminSelect label={t('spend.filters.category')} value={params.get('category') || ''} options={categoryOpts} onChange={v => setParam('category', v)} sm className="min-w-0" />
      <div className="col-span-2 sm:col-span-1 min-w-0">
        <label htmlFor="spend-search" className="block text-sm font-medium text-foreground-secondary mb-2">
          {t('tenants.filters.search')}
        </label>
        <input
          id="spend-search"
          className="w-full rounded-lg border border-border-default bg-surface-elevated px-3 h-control text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
          placeholder={t('spend.filters.searchPlaceholder')}
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>
    </div>
  )
}
