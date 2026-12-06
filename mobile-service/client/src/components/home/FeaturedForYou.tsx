import { useMemo } from 'react'
import { View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'use-intl'
import ProductCard from '../product/ProductCard'
import { Grid, SectionHeading } from './layout'
import { api } from '../../api/client'
import { toCard } from '../../lib/card'
import { useStoreConfig } from '../../hooks/useStoreConfig'
import { useAuthStore } from '../../stores/authStore'
import type { CardProduct, SectionProps } from '../../types/home'

// Mirror of controller-service components/visitor/FeaturedForYou.tsx (visitor variant, full layout).

type Row = Partial<CardProduct> & { handlingDays?: number } & Record<string, any>

interface ApiResponse {
  products: Row[]
  source?: string
  curated?: boolean
  fallback?: boolean
}

export default function FeaturedForYou({ section }: SectionProps) {
  const tr = useTranslations('mobile.home.featured')
  const userId = useAuthStore(s => s.user?.id ?? null)
  const { gstEnabled } = useStoreConfig().flags
  const { data } = useQuery({
    queryKey: ['recommendations', 'for-you', userId],
    queryFn: () => api<ApiResponse>('/api/recommendations/for-you'),
    retry: false,
  })

  // Only genuine personalised results; signed-out visitors get a best-sellers `fallback`, which stays hidden.
  // The route already returns card props; raw rows go through toCard. Built once per response, so the
  // memoized cards don't all re-render with the section.
  const products = useMemo(() => {
    const rows = data && !data.fallback && Array.isArray(data.products) ? data.products : []
    return rows.map(r => ({
      card: (typeof r.displayPrice === 'number' ? r : toCard(r as any, gstEnabled)) as CardProduct,
      handlingDays: typeof r.handlingDays === 'number' ? r.handlingDays : undefined,
    }))
  }, [data, gstEnabled])
  if (products.length === 0) return null

  // "Explore more" is hidden below sm on the web.
  return (
    <View className="px-4 py-12">
      <SectionHeading eyebrow={tr('eyebrow')} title={section.title || tr('title')} />
      <Grid cols={2} gap={16}>
        {products.map(p => (
          <ProductCard key={p.card.id} product={p.card} handlingDays={p.handlingDays} />
        ))}
      </Grid>
    </View>
  )
}
