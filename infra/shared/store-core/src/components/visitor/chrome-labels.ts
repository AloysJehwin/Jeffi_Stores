'use client'

// The built-in menu words in the visitor's language. A label the store changed is its own and stays as written.
import { useTranslations } from 'next-intl'

const LINKS: Record<string, [english: string, key: string]> = {
  '/': ['Home', 'home'],
  '/products': ['Products', 'products'],
  '/categories': ['Categories', 'categories'],
  '/about': ['About Us', 'about'],
  '/support': ['Support', 'support'],
  '/contact': ['Contact', 'contact'],
  '/legal': ['Policies', 'policies'],
  '/legal/privacy-policy': ['Privacy', 'privacy'],
}
// A Map: a column title is the store's text and may be any word, "constructor" included.
const COLUMNS = new Map([['Shop', 'shop'], ['Help', 'help'], ['Policies', 'policies']])

export function useChromeLabels() {
  const t = useTranslations('storefront.chrome')
  return {
    link<T extends { href: string; label: string }>(link: T): T {
      const known = LINKS[link.href]
      return known && known[0] === link.label ? { ...link, label: t(`nav.${known[1]}`) } : link
    },
    column(title: string) {
      const key = COLUMNS.get(title)
      return key ? t(`columns.${key}`) : title
    },
  }
}
