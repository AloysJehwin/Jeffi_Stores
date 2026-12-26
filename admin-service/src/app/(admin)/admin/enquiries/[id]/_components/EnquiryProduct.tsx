'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { api, Badge, Card } from '@/components/admin/kit'
import { useAp } from '@/contexts/AdminHostContext'
import { useHasScopes } from '@/contexts/AdminScopesContext'
import type { EnquiryDetail } from '@/lib/enquiries/detail'
import type { ChangeEnquiry } from '../EnquiryDetailClient'
import MatchControl, { type MatchHit } from './MatchControl'

interface ProductHit extends MatchHit {
  productId: string
  variantId: string | null
}
interface FoundProduct {
  id: string
  product_id: string
  variant_id: string | null
  name: string
  variant_name: string | null
  sku: string | null
}

// Any of these opens the product search (api/admin/labels/products).
const MAY_SEARCH = ['products:read', 'quotations:read', 'invoices:read', 'orders:read', 'inventory:read', 'labels:read']

const find = async (q: string): Promise<ProductHit[]> => {
  const { ok, data } = await api<{ products?: FoundProduct[] }>(`/api/admin/labels/products?limit=8&q=${encodeURIComponent(q)}`)
  if (!ok) return []
  return (data.products ?? [])
    .filter(p => !p.id.startsWith('subvariant:'))
    .map(p => ({ id: p.id, label: [p.name, p.variant_name].filter(Boolean).join(' - '), sublabel: p.sku, productId: p.product_id, variantId: p.variant_id }))
}

/** The store's own product behind the buyer's words. */
export default function EnquiryProduct({ e, canWrite, change }: { e: EnquiryDetail; canWrite: boolean; change: ChangeEnquiry }) {
  const t = useTranslations('admin.customers')
  const ap = useAp()
  const may = useHasScopes(MAY_SEARCH)
  const p = e.product
  const shown = p ? (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.image && <img src={p.image} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-lg border border-border-default object-contain" />}
      <div className="min-w-0">
        {may['products:read'] ? (
          <Link href={ap(`/admin/products/${p.id}/view`)} className="block break-words text-sm font-medium text-foreground hover:text-accent-500 hover:underline">
            {p.name}
          </Link>
        ) : (
          <p className="break-words text-sm font-medium text-foreground">{p.name}</p>
        )}
        <p className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
          {p.sku && <span className="font-mono">{p.sku}</span>}
          {!p.active && <Badge>{t('enquiries.detail.notOnSale')}</Badge>}
        </p>
      </div>
    </div>
  ) : (
    <p className="text-sm text-foreground-muted">{canWrite ? t('enquiries.detail.noProductPick') : t('enquiries.detail.noProductMatch')}</p>
  )

  return (
    <Card title={t('enquiries.detail.yourProduct')}>
      {canWrite ? (
        <MatchControl<ProductHit>
          matched={!!p}
          find={Object.values(may).some(Boolean) ? find : null}
          findLabel={t('enquiries.match.findProduct')}
          changeLabel={p ? t('enquiries.match.otherProduct') : t('enquiries.match.pickProduct')}
          onPick={h => change({ product: { productId: h.productId, variantId: h.variantId } })}
          onRemove={() => change({ product: null })}
        >
          {shown}
        </MatchControl>
      ) : (
        shown
      )}
    </Card>
  )
}
