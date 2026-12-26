'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import AdminSelect from './AdminSelect'
import { RequireWrite } from '@/contexts/AdminScopesContext'

interface Product {
  id: string
  name: string
  category_id: string
  category_name: string
}

interface Category {
  id: string
  name: string
  parent_category_id: string | null
}

export default function MisassignedProductsBanner({
  products,
  categories,
}: {
  products: Product[]
  categories: Category[]
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const router = useRouter()
  const [selections, setSelections] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [done, setDone] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [dismissed, setDismissed] = useState(false)

  const remaining = products.filter(p => !done[p.id])

  if (dismissed || remaining.length === 0) return null

  function subcatsFor(mainCategoryId: string) {
    return categories.filter(c => c.parent_category_id === mainCategoryId)
  }

  async function reassign(product: Product) {
    const newCatId = selections[product.id]
    if (!newCatId) return
    setSaving(s => ({ ...s, [product.id]: true }))
    setErrors(e => ({ ...e, [product.id]: '' }))
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category_id: newCatId }),
      })
      if (!res.ok) {
        const d = await res.json()
        throw new Error(d.error || tc('status.failed'))
      }
      setDone(d => ({ ...d, [product.id]: true }))
      router.refresh()
    } catch (e: any) {
      setErrors(err => ({ ...err, [product.id]: e.message || t('misassigned.error') }))
    } finally {
      setSaving(s => ({ ...s, [product.id]: false }))
    }
  }

  return (
    <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <svg
            className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
            />
          </svg>
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
            {t('misassigned.title', { count: remaining.length })}
          </p>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="text-amber-600 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-200 transition-colors"
          aria-label={t('misassigned.dismiss')}
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      <p className="text-xs text-amber-700 dark:text-amber-400 mb-4">
        {t('misassigned.hint')}
      </p>
      <div className="space-y-2">
        {remaining.map(product => {
          const subs = subcatsFor(product.category_id)
          return (
            <div
              key={product.id}
              className="flex flex-wrap items-center gap-2 text-sm bg-white dark:bg-surface-elevated rounded-lg border border-amber-200 dark:border-amber-800 px-3 py-2"
            >
              <span className="font-medium text-foreground basis-full min-w-0 truncate sm:flex-1 sm:basis-0" title={product.name}>{product.name}</span>
              <span title={product.category_name} className="min-w-0 max-w-full truncate text-xs text-amber-700 dark:text-amber-400">
                {product.category_name}
              </span>
              <span aria-hidden className="inline-block rtl:-scale-x-100 text-foreground-muted">→</span>
              <AdminSelect
                sm
                value={selections[product.id] || ''}
                onChange={v => setSelections(s => ({ ...s, [product.id]: v }))}
                placeholder={t('misassigned.selectSubcategory')}
                options={[
                  { value: '', label: t('misassigned.selectSubcategory') },
                  ...subs.map(sub => ({ value: sub.id, label: sub.name })),
                ]}
              />
              <RequireWrite scope="products:write">
                <button
                  onClick={() => reassign(product)}
                  disabled={!selections[product.id] || saving[product.id]}
                  className="text-xs bg-accent-500 hover:bg-accent-600 text-white px-2.5 h-control-sm rounded font-semibold transition-colors disabled:opacity-40"
                >
                  {saving[product.id] ? t('misassigned.moving') : t('misassigned.move')}
                </button>
              </RequireWrite>
              {errors[product.id] && (
                <span className="text-xs text-red-600 dark:text-red-400">{errors[product.id]}</span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
