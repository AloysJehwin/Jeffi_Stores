'use client'

import { useEffect, useState } from 'react'

export interface MailProduct {
  name: string
  slug: string
  /** What the shop asks; its lowest option's price where it has options, `from` where they cost differently. */
  amount: number
  from?: boolean
  /** The pack that price is for, where the shop sells packs. */
  pack?: string
}

/** Up to six products to point at in a mail: the featured ones, or those `query` finds. Asks only while `on`. */
export function useMailProducts(query: string, on: boolean) {
  const [products, setProducts] = useState<MailProduct[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!on) return
    const q = query.trim()
    let live = true
    const timer = setTimeout(
      async () => {
        setLoading(true)
        let items: MailProduct[] = []
        try {
          const res = await fetch(`/api/admin/mailer/products?${new URLSearchParams(q.length > 1 ? { q } : { featured: '1' })}`, { credentials: 'include' })
          const d = await res.json()
          if (Array.isArray(d.items)) items = d.items.slice(0, 6)
        } catch {
          // the picker says that nothing was found
        }
        if (!live) return
        setProducts(items)
        setLoading(false)
      },
      q ? 300 : 0
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, on])

  return { products, loading }
}
