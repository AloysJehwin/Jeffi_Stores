'use client'

import { useTranslations } from 'next-intl'
import { Package, Search } from 'lucide-react'
import AdminImage from '@/components/admin/AdminImage'
import { Badge } from '@/components/admin/kit/core'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import Ltr from '@/components/ui/Ltr'

interface ShownProduct {
  product_id: string
  product_name: string
  variant_name: string | null
  sub_variant_name: string | null
  sku: string | null
  supplier_sku?: string | null
  image_url: string | null
  live?: boolean
}

/** One of a supplier's products in a list: picture, name, option and codes. `link` opens the product. */
export function ProductCell({ p, link }: { p: ShownProduct; link?: boolean }) {
  const t = useTranslations('admin.commerce')
  const option = [p.variant_name, p.sub_variant_name].filter(Boolean).join(' / ')
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-border-default">
        <AdminImage src={p.image_url} alt="" className="h-full w-full object-cover" fallback={<Package className="h-4 w-4 text-foreground-muted" aria-hidden />} />
      </div>
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="font-medium text-foreground">
          {link ? (
            <ProductLink productId={p.product_id} name={p.product_name} sku={p.sku} className="text-accent-500 hover:underline">
              {p.product_name}
            </ProductLink>
          ) : (
            p.product_name
          )}
          {p.live === false && (
            <span className="ms-1.5">
              <Badge tone="muted">{t('purchaseOrders.supplierProducts.inactive')}</Badge>
            </span>
          )}
        </div>
        {option && <div className="text-xs font-normal text-foreground-secondary">{option}</div>}
        {(p.sku || p.supplier_sku) && (
          <div className="text-xs font-normal text-foreground-muted">
            {p.sku && <span className="font-mono"><Ltr>{p.sku}</Ltr></span>}
            {p.supplier_sku && <span className={p.sku ? 'ms-2' : ''}>{t('purchaseOrders.supplierProducts.supplierCode', { code: p.supplier_sku })}</span>}
          </div>
        )}
      </div>
    </div>
  )
}

/** The search field of a list whose pages come from the server. */
export function ListSearch({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) {
  return (
    <div className="relative min-w-[200px] flex-1">
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="field-md w-full border border-border-default bg-surface-elevated ps-9 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
      />
    </div>
  )
}
