'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Star } from 'lucide-react'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { badgeCls } from '@/components/admin/kit'

interface Props {
  productId: string
  isFeatured: boolean
  featuredCount: number
}

export default function FeaturedToggleButton({ productId, isFeatured, featuredCount }: Props) {
  const [loading, setLoading] = useState(false)
  const [optimistic, setOptimistic] = useState(isFeatured)
  const router = useRouter()
  const { showToast } = useToast()
  const t = useTranslations('admin.commerce')

  const toggle = async () => {
    if (loading) return
    const next = !optimistic

    if (next && featuredCount >= 6) {
      showToast(t('products.featured.maxWarning'), 'warning')
      return
    }

    setLoading(true)
    setOptimistic(next)

    const res = await fetch(`/api/products/${productId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_featured: next }),
    })

    if (!res.ok) {
      const data = await res.json()
      setOptimistic(!next) // revert
      showToast(data.error || t('products.featured.updateFailed'), 'error')
    } else {
      router.refresh()
    }
    setLoading(false)
  }

  return (
    <RequireWrite scope="products:write">
      <div className="relative inline-flex flex-col items-end">
        <button
          onClick={toggle}
          disabled={loading}
          title={
            optimistic ? t('products.featured.remove') : featuredCount >= 6 ? t('products.featured.maxReached') : t('products.featured.mark')
          }
          className={`${badgeCls(optimistic ? 'amber' : 'muted')} inline-flex items-center gap-1 transition-opacity hover:opacity-75 ${loading ? 'opacity-60 cursor-wait' : ''}`}
        >
          <Star className={`w-3 h-3 ${optimistic ? 'fill-current' : ''}`} />
          <span>{optimistic ? t('products.stats.featured') : t('products.featured.feature')}</span>
        </button>
      </div>
    </RequireWrite>
  )
}
