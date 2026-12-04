'use client'

import React, { useEffect, useCallback, useState } from 'react'
import Link from 'next/link'
import { Maximize2, Package, Star } from 'lucide-react'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import CopySku from '@/components/ui/CopySku'
import { Dialog, badgeCls } from '@/components/admin/kit'

// The product popup every admin screen opens from a product name (ProductLink) or a products-list row. Expand opens
// the full product page in this tab.

/** At least the id; a list row's other fields fill the header while the full product loads. */
export interface ProductSeed {
  id: string
  name?: string | null
  sku?: string | null
  [k: string]: any
}

interface Props {
  product: ProductSeed | null
  onClose: () => void
}

function ShelfLocationsSection({ productId }: { productId: string }) {
  const [locations, setLocations] = useState<{ location_display_code: string; quantity: number }[] | null>(null)

  useEffect(() => {
    fetch(`/api/admin/shelving/stock?product_id=${productId}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setLocations(d?.locations ?? []))
      .catch(() => setLocations([]))
  }, [productId])

  if (locations === null) return null
  if (locations.length === 0)
    return (
      <div className="px-5 pb-4">
        <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">Shelf Locations</p>
        <p className="text-xs text-foreground-muted italic">No stock assigned to any shelf location</p>
      </div>
    )

  return (
    <div className="px-5 pb-5">
      <p className="text-xs text-foreground-muted uppercase tracking-wide mb-2">Shelf Locations</p>
      <div className="flex flex-wrap gap-2">
        {locations.map(l => (
          <div
            key={l.location_display_code}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border-default bg-surface-secondary text-xs"
          >
            <span className="font-mono font-medium text-foreground">{l.location_display_code}</span>
            <span className="text-foreground-muted">·</span>
            <span className="font-semibold text-foreground">{l.quantity}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ProductPreviewDialog({ product, onClose }: Props) {
  const host = useAdminHost()
  const [detail, setDetail] = useState<any>(null)
  const [failed, setFailed] = useState(false)
  const [imgIdx, setImgIdx] = useState(0)
  const [loading, setLoading] = useState(false)

  const fetchDetail = useCallback(async (id: string) => {
    setLoading(true)
    setDetail(null)
    setFailed(false)
    setImgIdx(0)
    try {
      const res = await fetch(`/api/admin/products/${id}`)
      if (res.ok) setDetail(await res.json())
      else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (product) fetchDetail(product.id)
  }, [product, fetchDetail])

  if (!product) return null

  const p = detail || product
  const images: any[] = p.product_images || []
  const primaryImg = images.find((i: any) => i.is_primary) || images[0]
  const activeImg = images[imgIdx] || primaryImg
  const variants: any[] = detail?.product_variants || []
  const stock = p.has_variants ? Number(p.variant_inventory_total ?? 0) : Number(p.inventory_quantity ?? 0)

  return (
    <Dialog
      open={!!product}
      onClose={onClose}
      size="xl"
      zIndex="z-[1100]"
      title={p.name || 'Product'}
      description={
        p.sku ? (
          <span className="inline-flex items-center gap-1 font-mono">
            {p.sku}
            <CopySku sku={p.sku} />
          </span>
        ) : undefined
      }
      headerActions={
        <Link
          href={ap(`/admin/products/${product.id}`, host || undefined)}
          onClick={onClose}
          title="Open the full product page"
          className="control-sm whitespace-nowrap gap-1.5 px-2 text-xs font-semibold text-foreground-secondary hover:bg-surface-secondary hover:text-foreground"
        >
          <Maximize2 className="h-4 w-4" />
          Expand
        </Link>
      }
    >
      <div className="relative -m-5">
        {/* Loading overlay covers stale content while fetching */}
        {loading && (
          <div className="absolute inset-0 z-10 bg-surface-elevated/80 flex items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm text-foreground-muted">Loading details…</p>
            </div>
          </div>
        )}

        {detail && (
          <>
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Left — images */}
              <div>
                <div className="aspect-square rounded-lg overflow-hidden bg-surface-secondary border border-border-default mb-2">
                  {activeImg?.image_url ? (
                    <ImgWithSkeleton
                      src={activeImg.image_url}
                      alt={p.name}
                      blurhash={activeImg.blurhash}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-foreground-muted">
                      <Package className="w-12 h-12" />
                    </div>
                  )}
                </div>
                {images.length > 1 && (
                  <div className="flex gap-2 flex-wrap">
                    {images.map((img: any, idx: number) => (
                      <button
                        key={img.id ?? idx}
                        onClick={() => setImgIdx(idx)}
                        className={`w-12 h-12 rounded border-2 overflow-hidden flex-shrink-0 transition-colors ${idx === imgIdx ? 'border-accent-500' : 'border-border-default'}`}
                      >
                        <ImgWithSkeleton
                          src={img.thumbnail_url || img.image_url}
                          alt=""
                          blurhash={img.blurhash}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Right — details */}
              <div className="space-y-4">
                {/* Status badges */}
                <div className="flex flex-wrap gap-2">
                  <span
                    className={badgeCls(p.is_active ? 'green' : 'muted')}
                  >
                    {p.is_active ? 'Active' : 'Inactive'}
                  </span>
                  {p.is_featured && (
                    <span className={`${badgeCls('amber')} inline-flex items-center gap-1`}>
                      <Star className="w-3 h-3 fill-current" /> Featured
                    </span>
                  )}
                  {p.stock_status === 'Out of Stock' && (
                    <span className={badgeCls('red')}>
                      Out of Stock
                    </span>
                  )}
                  {p.stock_status === 'Low Stock' && (
                    <span className={badgeCls('amber')}>
                      Low Stock
                    </span>
                  )}
                </div>
                <ProductWarningBadges fragile={p.fragile} hazardous={p.hazardous} flammable={p.flammable} />

                {/* Price */}
                <div>
                  <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">Price</p>
                  {p.has_variants ? (
                    <p className="text-xl font-bold text-foreground">
                      From Rs.{' '}
                      {Number(p.variant_min_price || 0).toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                  ) : (
                    <div className="flex items-baseline gap-3">
                      <p className="text-xl font-bold text-foreground">
                        Rs.{' '}
                        {Number(p.base_price || 0).toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      {p.mrp && Number(p.mrp) > Number(p.base_price) && (
                        <p className="text-sm text-foreground-muted line-through">
                          Rs.{' '}
                          {Number(p.mrp).toLocaleString('en-IN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Meta grid */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div>
                    <p className="text-xs text-foreground-muted">Category</p>
                    <p className="text-foreground font-medium">{p.categories?.name || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground-muted">Brand</p>
                    <p className="text-foreground font-medium">{p.brands?.name || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground-muted">Inventory Stock</p>
                    <p className="text-foreground font-medium">
                      {stock}
                      {p.has_variants && <span className="ml-1 text-xs text-foreground-muted">(across variants)</span>}
                    </p>
                  </div>
                  {!p.has_variants && (
                    <div>
                      <p className="text-xs text-foreground-muted">Listed (Online)</p>
                      <p className="text-foreground font-medium">{p.stock_status || '—'}</p>
                    </div>
                  )}
                  <div>
                    <p className="text-xs text-foreground-muted">HSN Code</p>
                    <p className="text-foreground font-medium">{p.hsn_code || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground-muted">GST Rate</p>
                    <p className="text-foreground font-medium">
                      {p.gst_percentage != null ? `${p.gst_percentage}%` : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground-muted">Base Price</p>
                    <p className="text-foreground font-medium">
                      {p.base_price
                        ? `Rs. ${Number(p.base_price).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '—'}
                    </p>
                  </div>
                </div>

                {/* Description */}
                {p.description && (
                  <div>
                    <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">Description</p>
                    <p className="text-sm text-foreground leading-relaxed line-clamp-4" title={p.description}>{p.description}</p>
                  </div>
                )}
              </div>
            </div>

            {(p.ai_description ||
              p.ai_product_type ||
              p.ai_use_cases?.length ||
              p.ai_keywords?.length ||
              p.ai_features?.length ||
              p.ai_search_tags?.length ||
              p.ai_who_uses_it ||
              p.ai_application) && (
              <div className="px-5 pb-4 border-t border-border-default pt-4">
                <p className="text-xs text-foreground-muted uppercase tracking-wide mb-3">AI Intelligence</p>
                <div className="space-y-3">
                  {p.ai_product_type && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-0.5">Type</p>
                      <span className="text-xs font-medium text-accent-500">
                        {p.ai_product_type}
                      </span>
                    </div>
                  )}
                  {p.ai_description && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-0.5">AI Description</p>
                      <p className="text-xs text-foreground leading-relaxed">{p.ai_description}</p>
                    </div>
                  )}
                  {p.ai_application && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-0.5">Application</p>
                      <p className="text-xs text-foreground">{p.ai_application}</p>
                    </div>
                  )}
                  {p.ai_who_uses_it && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-0.5">Who Uses It</p>
                      <p className="text-xs text-foreground">{p.ai_who_uses_it}</p>
                    </div>
                  )}
                  {p.ai_use_cases?.length > 0 && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-1">Use Cases</p>
                      <div className="flex flex-wrap gap-1">
                        {p.ai_use_cases.map((t: string) => (
                          <span
                            key={t}
                            className="text-[10px] px-1.5 py-0.5 bg-accent-500/10 text-accent-500 rounded"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {p.ai_keywords?.length > 0 && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-1">Keywords</p>
                      <div className="flex flex-wrap gap-1">
                        {p.ai_keywords.map((t: string) => (
                          <span
                            key={t}
                            className="text-[10px] px-1.5 py-0.5 bg-surface-secondary text-foreground-secondary rounded"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {p.ai_features?.length > 0 && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-1">Features</p>
                      <div className="flex flex-wrap gap-1">
                        {p.ai_features.map((t: string) => (
                          <span
                            key={t}
                            className="text-[10px] px-1.5 py-0.5 bg-surface-secondary text-foreground-secondary rounded"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {p.ai_search_tags?.length > 0 && (
                    <div>
                      <p className="text-[10px] text-foreground-muted uppercase tracking-wide mb-1">Search Tags</p>
                      <div className="flex flex-wrap gap-1">
                        {p.ai_search_tags.map((t: string) => (
                          <span
                            key={t}
                            className="text-[10px] px-1.5 py-0.5 bg-surface-secondary text-foreground-secondary rounded"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            <ShelfLocationsSection productId={p.id} />

            {/* Variants table */}
            {variants.length > 0 && (
              <div className="px-5 pb-5">
                <p className="text-xs text-foreground-muted uppercase tracking-wide mb-2">
                  Variants ({variants.length})
                </p>
                <div className="rounded-lg border border-border-default overflow-x-auto">
                  <table className="w-full text-sm divide-y divide-border-default sm:table-fixed">
                    <thead className="bg-surface-secondary">
                      <tr>
                        <th className="px-3 py-2 text-left text-xs text-foreground-muted font-medium sm:w-[26%]">Name</th>
                        <th className="px-3 py-2 text-left text-xs text-foreground-muted font-medium sm:w-[16%]">SKU</th>
                        <th className="px-3 py-2 text-right text-xs text-foreground-muted font-medium sm:w-[18%]">Price</th>
                        <th className="px-3 py-2 text-right text-xs text-foreground-muted font-medium sm:w-[12%]">
                          Inventory
                        </th>
                        <th className="hidden sm:table-cell px-3 py-2 text-left text-xs text-foreground-muted font-medium sm:w-[16%]">
                          Listed
                        </th>
                        <th className="hidden sm:table-cell px-3 py-2 text-left text-xs text-foreground-muted font-medium sm:w-[12%]">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-default">
                      {variants.map((v: any) => {
                        const subs: any[] = v.sub_variants || []
                        const hasSubs = subs.length > 0
                        const vInventory = hasSubs
                          ? Number(v.sub_variant_stock_total || 0)
                          : Number(v.inventory_quantity || 0)
                        const vListed = hasSubs
                          ? subs.some((sv: any) => sv.stock_status && sv.stock_status !== 'Out of Stock')
                            ? 'In Stock'
                            : 'Out of Stock'
                          : v.stock_status || '—'
                        const vMinPrice = hasSubs ? Number(v.sub_variant_min_price || 0) : Number(v.price || 0)
                        return (
                          <React.Fragment key={v.id}>
                            <tr className="hover:bg-surface-secondary">
                              <td className="px-3 py-2 truncate font-medium text-foreground" title={v.variant_name}>
                                {v.variant_name}
                                {hasSubs && (
                                  <span className="ml-1.5 text-[10px] font-normal text-foreground-muted">
                                    ({subs.length} sub)
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 truncate text-foreground-muted" title={v.sku}>
                                <span className="flex min-w-0 items-center gap-1">
                                  <span className="truncate">{v.sku || '—'}</span>
                                  {v.sku && <CopySku sku={v.sku} />}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-foreground">
                                {hasSubs
                                  ? `From Rs. ${vMinPrice.toLocaleString('en-IN')}`
                                  : `Rs. ${Number(v.price || 0).toLocaleString('en-IN')}`}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-foreground font-medium">{vInventory}</td>
                              <td className="hidden sm:table-cell px-3 py-2 text-foreground-muted whitespace-nowrap">{vListed}</td>
                              <td className="hidden sm:table-cell px-3 py-2">
                                <span
                                  className={badgeCls(v.is_active ? 'green' : 'muted')}
                                >
                                  {v.is_active ? 'Active' : 'Off'}
                                </span>
                              </td>
                            </tr>
                            {hasSubs &&
                              subs.map((sv: any) => (
                                <tr
                                  key={sv.id}
                                  className="bg-surface-secondary/30 hover:bg-surface-secondary/50 text-xs"
                                >
                                  <td
                                    className="px-3 py-1.5 pl-6 truncate text-foreground-secondary"
                                    title={sv.sub_variant_name}
                                  >
                                    ↳ {sv.sub_variant_name}
                                  </td>
                                  <td className="px-3 py-1.5 truncate text-foreground-muted" title={sv.sku}>
                                    <span className="flex min-w-0 items-center gap-1">
                                      <span className="truncate">{sv.sku || '—'}</span>
                                      {sv.sku && <CopySku sku={sv.sku} />}
                                    </span>
                                  </td>
                                  <td className="px-3 py-1.5 text-right tabular-nums text-foreground">
                                    {sv.price ? `Rs. ${Number(sv.price).toLocaleString('en-IN')}` : '—'}
                                  </td>
                                  <td className="px-3 py-1.5 text-right tabular-nums text-foreground font-medium">
                                    {sv.inventory_quantity ?? 0}
                                  </td>
                                  <td className="hidden sm:table-cell px-3 py-1.5 text-foreground-muted whitespace-nowrap">
                                    {sv.stock_status || '—'}
                                  </td>
                                  <td className="hidden sm:table-cell px-3 py-1.5">
                                    <span
                                      className={badgeCls(sv.is_active ? 'green' : 'muted')}
                                    >
                                      {sv.is_active ? 'Active' : 'Off'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                          </React.Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* Placeholder height while loading so the dialog isn't tiny */}
        {loading && !detail && <div className="h-64" />}
        {failed && !loading && <p className="p-5 text-sm text-foreground-muted">This product could not be loaded. It may have been deleted.</p>}
      </div>
    </Dialog>
  )
}
