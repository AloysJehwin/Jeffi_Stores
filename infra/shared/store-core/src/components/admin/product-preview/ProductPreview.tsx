'use client'

import { createContext, useContext, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import type { ProductSeed } from './ProductPreviewDialog'

// One product popup for the whole admin panel. AdminShell mounts the provider; ProductLink opens it on a plain click
// and keeps the link's own behaviour for Cmd/Ctrl/Shift/middle click (a new tab or window). Outside the provider a
// ProductLink is an ordinary link.

const ProductPreviewDialog = dynamic(() => import('./ProductPreviewDialog'), { ssr: false })

const Ctx = createContext<{ open: (product: ProductSeed) => void } | null>(null)

export function ProductPreviewProvider({ children }: { children: ReactNode }) {
  const [product, setProduct] = useState<ProductSeed | null>(null)
  const value = useMemo(() => ({ open: (p: ProductSeed) => setProduct({ ...p }) }), [])
  return (
    <Ctx.Provider value={value}>
      {children}
      {product && <ProductPreviewDialog product={product} onClose={() => setProduct(null)} />}
    </Ctx.Provider>
  )
}

/** Opens the product popup; null outside AdminShell. */
export const useProductPreview = () => useContext(Ctx)

const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

export function ProductLink({
  productId,
  name,
  sku,
  className,
  title,
  ariaLabel,
  children,
}: {
  productId: string
  /** Shown in the popup's header while the product loads. */
  name?: string | null
  sku?: string | null
  className?: string
  title?: string
  /** For an icon-only link. */
  ariaLabel?: string
  children: ReactNode
}) {
  const host = useAdminHost()
  const preview = useProductPreview()
  return (
    <Link
      href={ap(`/admin/products/${productId}`, host || undefined)}
      prefetch={false}
      className={className}
      title={title}
      aria-label={ariaLabel}
      onClick={e => {
        // Never also trigger a clickable row or card it sits in.
        e.stopPropagation()
        if (!preview || e.defaultPrevented || !plainClick(e)) return
        e.preventDefault()
        preview.open({ id: productId, name, sku })
      }}
    >
      {children}
    </Link>
  )
}
