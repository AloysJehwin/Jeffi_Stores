'use client'

import { pageHrefFrom, type PageUrls } from '@/lib/admin/page-urls'
import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useHasScope } from '@/contexts/AdminScopesContext'
import Link from 'next/link'
import { Star } from 'lucide-react'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { useAp } from '@/contexts/AdminHostContext'
import FeaturedToggleButton from './_components/FeaturedToggleButton'
import ProductImage from './_components/ProductImage'
import ProductDetailModal from '@/components/admin/product-preview/ProductPreviewDialog'
import ProductLabelModal from './_components/ProductLabelModal'
import ProductsMobileList from './_components/ProductsMobileList'
import DraftConfirmModal from '@/components/admin/DraftConfirmModal'
import type { Picked } from '@/components/admin/channels/ChannelChoice'
import PickedBar, { pickedCls } from '@/components/admin/channels/PickedBar'
import SalesChannelsDialog, { useMyChannels } from '@/components/admin/channels/SalesChannelsDialog'
import HoverCard from '@/components/ui/HoverCard'
import CopySku from '@/components/ui/CopySku'
import { DataTable, badgeCls, useActionToast, type DataCol, type LoadPage } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'

interface Props {
  products: any[]
  featuredCount: number
  total: number
  page: number
  pageSize: number
  pageUrls: PageUrls
  backUrl?: string
  isSuperAdmin?: boolean
  canWrite?: boolean
  loadPage?: LoadPage<any>
}

const rs = (n: unknown) => formatNumber(Number(n || 0), { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Inventory / listed / online stock for one row, with the per-variant hover breakdown. */
function StockCell({ product }: { product: any }) {
  const t = useTranslations('admin.commerce')
  const invStock = product.has_variants ? Number(product.variant_inventory_total) : Number(product.inventory_quantity ?? 0)
  const listedStock = product.has_variants ? Number(product.variant_stock_total) : null
  const stockStatus: string = product.stock_status || 'In Stock'
  const isOut = invStock === 0 || stockStatus === 'Out of Stock'
  const isLow = !isOut && (stockStatus === 'Low Stock' || (product.has_variants && invStock > 0 && invStock <= 3))
  const invColor = isOut ? 'text-red-600 dark:text-red-400' : isLow ? 'text-orange-500 dark:text-orange-400' : 'text-foreground'
  const statusColor = isOut ? 'text-red-600 dark:text-red-400' : isLow ? 'text-orange-500 dark:text-orange-400' : 'text-green-600 dark:text-green-400'
  const qtyColor = (n: number) => (n === 0 ? 'text-red-600 dark:text-red-400' : n <= 3 ? 'text-orange-500 dark:text-orange-400' : 'text-foreground')
  return (
    <div className="text-xs space-y-0.5 tabular-nums">
      <div className="flex items-center gap-1">
        <span className="text-foreground-muted shrink-0">{t('products.table.inv')}</span>
        <span className={`font-semibold ${invColor}`}>{invStock}</span>
        {product.has_variants && (
          <HoverCard
            trigger={<span className="text-[10px] text-accent-500 underline decoration-dotted underline-offset-2 cursor-default">(v)</span>}
            align="left"
            side="bottom"
            width="240px"
          >
            <div className="p-3 space-y-2">
              <p className="text-xs font-semibold text-foreground">{t('products.table.variantStock')}</p>
              {Array.isArray(product.product_variants) && product.product_variants.length > 0 ? (
                <div className="border-t border-border-default pt-2 space-y-1.5">
                  {product.product_variants.map((v: any) => {
                    const hasSubs = Array.isArray(v.sub_variants) && v.sub_variants.length > 0
                    const vInv = hasSubs ? Number(v.sub_variant_inventory_total || 0) : Number(v.inventory_quantity || 0)
                    return (
                      <div key={v.id} className="text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-foreground font-medium truncate" title={v.variant_name}>{v.variant_name}</span>
                          {!hasSubs && <span className={`font-semibold shrink-0 ${qtyColor(vInv)}`}>{vInv}</span>}
                        </div>
                        {hasSubs && (
                          <div className="ms-2 mt-0.5 space-y-0.5">
                            {v.sub_variants.map((sv: any) => {
                              const svInv = Number(sv.inventory_quantity || 0)
                              return (
                                <div key={sv.id} className="flex items-center justify-between gap-2">
                                  <span className="text-foreground-muted truncate" title={sv.sub_variant_name}>{sv.sub_variant_name}</span>
                                  <span className={`font-semibold shrink-0 ${qtyColor(svInv)}`}>{svInv}</span>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="text-xs text-foreground-muted border-t border-border-default pt-2">{t('products.table.noVariantData')}</p>
              )}
            </div>
          </HoverCard>
        )}
      </div>
      {listedStock !== null && (
        <div className="flex items-center gap-1">
          <span className="text-foreground-muted shrink-0">{t('products.table.listed')}</span>
          <span className="text-foreground">{listedStock}</span>
        </div>
      )}
      <div className="flex items-center gap-1">
        <span className="text-foreground-muted shrink-0">{t('products.table.online')}</span>
        <span className={`font-semibold ${statusColor}`}>{stockStatus === 'Out of Stock' ? t('products.stockShort.out') : stockStatus === 'Low Stock' ? t('products.stockShort.low') : t('products.stockShort.inStock')}</span>
      </div>
    </div>
  )
}

function PriceCell({ product }: { product: any }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  // India keeps its Rs. figures; abroad a price keeps its cents in the store's currency.
  const shown = (n: unknown) => (india ? `Rs. ${rs(n)}` : f.money(Number(n || 0)))
  const price = product.has_variants ? product.variant_min_price : product.base_price
  const mrp = product.has_variants ? product.variant_min_mrp : product.mrp
  return (
    <div className="flex items-baseline justify-end gap-1.5 text-sm font-semibold text-foreground tabular-nums">
      <span>
        {product.has_variants ? (india ? t('products.table.fromPrice', { price: rs(price) }) : t('products.abroad.fromPrice', { price: shown(price) })) : shown(price)}
      </span>
      {mrp && Number(mrp) > Number(price || 0) && <span className="text-xs text-foreground-muted line-through font-normal">{shown(mrp)}</span>}
    </div>
  )
}

export default function ProductsTableClient({
  products,
  featuredCount,
  total,
  page,
  pageSize,
  pageUrls,
  loadPage,
  backUrl = '/admin/products',
  isSuperAdmin = false,
  canWrite = false,
}: Props) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const canLabels = useHasScope('labels:read')
  const toast = useActionToast()
  const [selected, setSelected] = useState<any>(null)
  const [labelProduct, setLabelProduct] = useState<{ id: string; name: string; has_variants: boolean } | null>(null)
  const [activeStates, setActiveStates] = useState<Record<string, boolean>>({})
  const [draftProduct, setDraftProduct] = useState<{
    id: string
    name: string
    sku: string | null
    backUrl: string
  } | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const router = useRouter()
  const [gone, setGone] = useState<Set<string>>(new Set())

  // Ticked for the sales channels; `all` is what the filters match, loaded or not. A change of the filters starts over.
  const tn = useTranslations('admin.core')
  const tk = useTranslations('admin.kit')
  const tp = useTranslations('admin.marketing.channelProducts')
  const f = useStoreFormatters()
  const filters = useSearchParams().toString()
  const pickable = useMyChannels().length > 0
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [all, setAll] = useState(false)
  // What the dialog was opened for: the list behind it may load anew meanwhile.
  const [choosing, setChoosing] = useState<{ what: Picked; picked: string } | null>(null)
  const pick = (next: Set<string>) => {
    setAll(false)
    setTicked(next)
  }
  const picked = all ? total : ticked.size
  const choose = () =>
    setChoosing({
      what: all ? { filter: filters } : { ids: [...ticked] },
      picked: all ? tp('pick.all', { count: f.number(picked) }) : tk('filters.selected', { count: f.number(picked) }),
    })

  async function handleToggleActive(productId: string, currentActive: boolean) {
    const next = !currentActive
    setActiveStates(prev => ({ ...prev, [productId]: next }))
    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: next }),
      })
      if (!res.ok) {
        setActiveStates(prev => ({ ...prev, [productId]: currentActive }))
        toast.error(t('products.errors.updateStatus'))
      }
    } catch {
      setActiveStates(prev => ({ ...prev, [productId]: currentActive }))
      toast.error(t('products.errors.updateStatus'))
    }
  }

  async function handleDelete(productId: string) {
    setDeletingId(productId)
    try {
      const res = await fetch(`/api/admin/products/${productId}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        // Hidden at once (a digital product with history is only deactivated); the refresh redraws the counts.
        if (data.deactivated) setActiveStates(prev => ({ ...prev, [productId]: false }))
        else setGone(prev => new Set(prev).add(productId))
        router.refresh()
      } else {
        toast.error(data.error || t('products.errors.deleteProduct'))
      }
    } finally {
      setDeletingId(null)
    }
  }

  const thumb = (product: any) =>
    product.product_images?.find((img: any) => img.is_primary)?.thumbnail_url || product.product_images?.[0]?.thumbnail_url

  const cols: DataCol<any>[] = [
    {
      key: 'name',
      label: t('products.columns.product'),
      sortParam: 'name',
      render: product => (
        <div className="flex items-center gap-2 min-w-0 max-w-[220px] lg:max-w-[280px] xl:max-w-[320px]">
          <div className="flex-shrink-0 h-10 w-10">
            <ProductImage thumbnailUrl={thumb(product)} altText={product.name} />
          </div>
          <div className="min-w-0 overflow-hidden">
            <HoverCard
              trigger={
                <Link
                  href={ap(`/admin/products/${product.id}`)}
                  onClick={e => e.stopPropagation()}
                  className="text-sm font-medium text-foreground hover:text-accent-500 transition-colors truncate block w-full"
                >
                  {product.is_featured && <Star className="inline w-3 h-3 me-1 -mt-0.5 fill-current text-yellow-500" />}
                  {product.name}
                </Link>
              }
              align="left"
              side="bottom"
              width="280px"
            >
              <div className="p-3 space-y-2.5">
                <div className="flex gap-3 items-start">
                  {product.product_images?.[0] && (
                    <div className="flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border border-border-default bg-surface-secondary">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumb(product)} alt={product.name} className="w-full h-full object-cover" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground leading-tight truncate" title={product.name}>{product.name}</p>
                    <p className="text-xs text-foreground-muted mt-0.5">
                      <span className="inline-flex max-w-full items-center gap-1 font-mono">
                        <span className="min-w-0 break-all"><Ltr>{product.sku}</Ltr></span>
                        {product.sku && <CopySku sku={product.sku} />}
                      </span>
                    </p>
                    <div className="flex gap-1 mt-1 flex-wrap">
                      <span className={badgeCls(product.is_active ? 'green' : 'muted')}>{product.is_active ? tc('status.active') : tc('status.inactive')}</span>
                      {product.is_featured && (
                        <span className={`${badgeCls('amber')} inline-flex items-center gap-1`}>
                          <Star className="w-3 h-3 fill-current" /> {t('products.stats.featured')}
                        </span>
                      )}
                    </div>
                    <ProductWarningBadges fragile={product.fragile} hazardous={product.hazardous} flammable={product.flammable} size="xs" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs border-t border-border-default pt-2">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-foreground-muted">{t('products.columns.category')}</p>
                    <p className="text-foreground font-medium">{product.categories?.name || '-'}</p>
                  </div>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-foreground-muted">{t('products.columns.brand')}</p>
                    <p className="text-foreground font-medium">{product.brands?.name || '-'}</p>
                  </div>
                </div>
                {product.description && <p className="text-xs text-foreground-secondary leading-snug line-clamp-2 border-t border-border-default pt-2">{product.description}</p>}
                <p className="text-xs text-accent-500 font-medium">{t('products.table.clickRow')}</p>
              </div>
            </HoverCard>
            <ProductWarningBadges fragile={product.fragile} hazardous={product.hazardous} flammable={product.flammable} size="xs" />
          </div>
        </div>
      ),
    },
    {
      key: 'sku',
      label: t('products.columns.sku'),
      sortParam: 'sku',
      render: product => (
        <span className="inline-flex items-center gap-1 font-mono text-xs text-foreground-secondary">
          <span className="max-w-[160px] truncate" title={product.sku || undefined}><Ltr>{product.sku}</Ltr></span>
          {product.sku && <CopySku sku={product.sku} />}
        </span>
      ),
    },
    { key: 'category', label: t('products.columns.category'), sortParam: 'category', hideBelow: 'md', render: product => <span className="block max-w-[160px] truncate text-foreground" title={product.categories?.name || undefined}>{product.categories?.name || 'N/A'}</span> },
    { key: 'brand', label: t('products.columns.brand'), sortParam: 'brand', hideBelow: 'lg', render: product => <span className="block max-w-[160px] truncate text-foreground" title={product.brands?.name || undefined}>{product.brands?.name || 'N/A'}</span> },
    { key: 'price', label: t('products.columns.price'), sortParam: 'price', num: true, render: product => <PriceCell product={product} /> },
    { key: 'stock', label: t('products.columns.stock'), sortParam: 'stock', render: product => <StockCell product={product} /> },
    {
      key: 'status', exportKey: 'active',
      label: t('products.columns.status'),
      sortParam: 'status',
      render: product => {
        const active = activeStates[product.id] ?? product.is_active
        return (
          <div className="flex items-center gap-1.5 flex-nowrap whitespace-nowrap" onClick={e => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => canWrite && handleToggleActive(product.id, active)}
              disabled={!canWrite}
              title={canWrite ? (active ? t('products.table.clickDeactivate') : t('products.table.clickActivate')) : undefined}
              className={`${badgeCls(active ? 'green' : 'muted')} transition-opacity ${canWrite ? 'hover:opacity-75 cursor-pointer' : 'cursor-default'}`}
            >
              {active ? tc('status.active') : tc('status.inactive')}
            </button>
            {canWrite && <FeaturedToggleButton productId={product.id} isFeatured={product.is_featured} featuredCount={featuredCount} />}
          </div>
        )
      },
    },
  ]

  return (
    <>
      {picked > 0 && (
        <PickedBar all={all} number={picked} total={total} onAll={() => setAll(true)} onClear={() => pick(new Set())} className="mb-3">
          <button type="button" onClick={choose} aria-haspopup="dialog" className={pickedCls}>
            {tn('nav.groups.salesChannels')}
          </button>
        </PickedBar>
      )}
      <DataTable<any>
        mode="server"
        selectable={pickable}
        selection={{ selected: ticked, all, onChange: pick }}
        loadPage={loadPage}
        rows={products}
        cols={cols}
        rowKey={p => p.id}
        hide={p => gone.has(String(p.id))}
        exportKey="products"
        ownColumns={{ list: 'products' }}
        cardHead={{ title: 'name', status: 'status', amount: 'price' }}
        total={total}
        page={page}
        pageSize={pageSize}
        pageHref={pageHrefFrom(pageUrls)}
        onRowClick={setSelected}
        mobile={rows => <ProductsMobileList products={rows} featuredCount={featuredCount} backUrl={backUrl} isSuperAdmin={isSuperAdmin} canWrite={canWrite} />}
        empty={{ title: t('products.table.emptyTitle'), body: t('products.table.emptyBody') }}
        rowActions={product => [
          {
            key: 'view',
            kind: 'open',
            label: t('products.table.viewDetails'),
            href: ap(`/admin/products/${product.id}`),
          },
          {
            key: 'edit-active',
            kind: 'edit',
            label: t('products.table.editProduct'),
            hidden: !canWrite || !product.is_active,
            onSelect: () =>
              setDraftProduct({
                id: product.id,
                name: String(product.name || ''),
                sku: product.sku ? String(product.sku) : null,
                backUrl,
              }),
          },
          {
            key: 'edit-inactive',
            kind: 'edit',
            label: t('products.table.editProduct'),
            hidden: !canWrite || product.is_active,
            href: ap(`/admin/products/${product.id}/edit?back=${encodeURIComponent(backUrl)}`),
          },
          {
            key: 'print-label',
            kind: 'print',
            label: t('products.table.printLabel'),
            hidden: !canLabels,
            onSelect: () => setLabelProduct({ id: product.id, name: product.name, has_variants: product.has_variants }),
          },
          {
            key: 'download-ad',
            kind: 'download',
            label: t('products.table.downloadAd'),
            href: `/api/admin/products/${product.id}/ad-image`,
            download: true,
          },
          {
            key: 'delete',
            kind: 'delete',
            label: t('products.table.deleteProduct'),
            hidden: !isSuperAdmin || !canWrite,
            busy: deletingId === product.id,
            onSelect: () => handleDelete(product.id),
            confirm: {
              message: t('products.table.deleteConfirm', { name: product.name }),
              confirmLabel: tc('actions.delete'),
              variant: 'danger',
            },
          },
        ]}
      />

      {choosing && (
        <SalesChannelsDialog
          {...choosing}
          onClose={changed => {
            setChoosing(null)
            if (!changed) return
            pick(new Set())
            // The filters may ask for what was just changed.
            router.refresh()
          }}
        />
      )}
      <ProductDetailModal product={selected} onClose={() => setSelected(null)} />
      <ProductLabelModal product={labelProduct} onClose={() => setLabelProduct(null)} />
      {draftProduct && (
        <DraftConfirmModal
          productId={draftProduct.id}
          productName={draftProduct.name}
          productSku={draftProduct.sku}
          existingDraftId={null}
          backUrl={draftProduct.backUrl}
          onClose={() => setDraftProduct(null)}
        />
      )}
    </>
  )
}
