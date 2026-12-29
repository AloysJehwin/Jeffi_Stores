'use client'

// The product sort names in the visitor's language. A name that is not the built-in English stays as given.
import { useTranslations } from 'next-intl'

const SORTS: Record<string, [english: string, key: string]> = {
  featured: ['Featured', 'featured'],
  best_sellers: ['Best sellers', 'bestSellers'],
  newest: ['Newest first', 'newest'],
  price_asc: ['Price: low to high', 'priceAsc'],
  price_desc: ['Price: high to low', 'priceDesc'],
  name_asc: ['Name: A to Z', 'nameAsc'],
}

export function useSortLabel() {
  const t = useTranslations('storefront.listing.sort')
  return (id: string, label: string) => {
    const known = SORTS[id]
    // i18n-keys: storefront.listing.sort.*
    return known && known[0] === label ? t(known[1]) : label
  }
}
