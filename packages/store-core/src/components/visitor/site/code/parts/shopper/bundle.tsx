import { Fragment, type ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import FrequentlyBoughtTogether from '@/components/visitor/pdp/FrequentlyBoughtTogether'
import type { PdpCard } from '@/components/visitor/pdp/pdp'
import { bundleWith } from '@/lib/catalog/product-affinity'
import { cardPropsFor, getProductCardsByIds } from '@/lib/catalog/product-cards'
import { withCardStock } from '@/lib/catalog/live-stock'
import { smallestBuyPrice } from '@/lib/catalog/sub-option-on-offer'
import { localizedCards } from '@/lib/i18n/content/entities/catalog-read'
import type { RenderCtx } from '@/lib/site/code/registry'
import { money } from '@/lib/site/data/format'
import { siteFormat } from '@/lib/site/data/site-format'
import type { ProductView, SiteData } from '@/lib/site/data/types'
import { productParts, type ProductPartsData } from '../product/context'
import { currentProduct } from '../product/server'

// The ProductBundle part. On a product page: the bundle the store's orders and catalogue give (bundleWith), drawn by
// FrequentlyBoughtTogether with its tick boxes and add to cart. Elsewhere (the onboarding preview): a still look-alike
// from the catalogue being previewed.

const MAX = 3
const BOX = 'ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6'
const bundles = new WeakMap<object, Promise<PdpCard[]>>()

const sellable = (p: PdpCard) => p.hasVariants || !!p.isDigital || Number(p.effectiveStock) > 0
const limitOf = (props: Record<string, unknown>) => Math.min(MAX, Math.max(1, Math.floor(Number(props.limit) || 2)))

/** The page's bundle, read once however many sections ask. */
function pageBundle(parts: ProductPartsData): Promise<PdpCard[]> {
  let hit = bundles.get(parts)
  if (!hit) {
    hit = (async () => {
      const p = parts.product
      const ids = await bundleWith({ id: String(p.id), categoryId: p.category_id ?? null, price: smallestBuyPrice(p, true) }, MAX * 2)
      if (!ids.length) return []
      const rows = await localizedCards(await withCardStock(await getProductCardsByIds(ids, parts.gstEnabled)))
      const order = new Map(ids.map((id, i) => [id, i]))
      return (cardPropsFor(rows, parts.gstEnabled) as PdpCard[])
        .filter(sellable)
        .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
        .slice(0, MAX)
    })().catch(() => [])
    bundles.set(parts, hit)
  }
  return hit
}

/** Off a product page: the previewed product and others from its category. */
async function sampleBundle(data: SiteData, limit: number): Promise<ProductView[]> {
  const p = await currentProduct({ data } as RenderCtx)
  if (!p) return []
  const others = (await data.products({ sort: 'best_sellers', limit: limit + 1, ...(p.categorySlug ? { category: p.categorySlug } : {}) }).catch(() => [])).filter(v => v.id !== p.id)
  return others.length ? [p, ...others.slice(0, limit)] : []
}

/** How many products the bundle offers with this one (none hides its section). */
export async function bundleCount(data: SiteData, props: Record<string, unknown>): Promise<number> {
  const parts = productParts()
  if (parts) return Math.min(limitOf(props), (await pageBundle(parts)).length)
  return Math.max(0, (await sampleBundle(data, limitOf(props))).length - 1)
}

export async function renderBundle(ctx: RenderCtx, props: Record<string, unknown>): Promise<ReactNode> {
  const className = typeof props.className === 'string' && props.className.trim() ? props.className : undefined
  const parts = productParts()
  if (parts) {
    const others = (await pageBundle(parts)).slice(0, limitOf(props))
    if (!others.length) return null
    const p = parts.product
    return (
      <FrequentlyBoughtTogether
        current={cardPropsFor([p], parts.gstEnabled)[0] as PdpCard}
        others={others}
        launchDate={p.launch_date}
        discontinueDate={p.discontinue_date}
        className={className ?? BOX}
      />
    )
  }
  const items = await sampleBundle(ctx.data, limitOf(props))
  if (!items.length) return null
  const [t, f] = await Promise.all([getTranslations('storefront.product'), siteFormat()])
  const total = items.reduce((n, v) => n + v.price.value, 0)
  return (
    <section className={className ?? BOX}>
      <h2 className="ui-heading text-lg sm:text-xl font-bold text-foreground mb-4">{t('bundle.title')}</h2>
      <div className="flex flex-col lg:flex-row lg:items-start gap-5 lg:gap-8">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto pb-1 mb-4" aria-hidden="true">
            {items.map((v, i) => (
              <Fragment key={v.id}>
                {i > 0 && <span className="shrink-0 text-lg font-semibold text-foreground-muted">+</span>}
                <span className="ui-media block w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-lg border border-border-default bg-surface overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {v.image && <img src={v.image} alt="" className="w-full h-full object-contain p-1" />}
                </span>
              </Fragment>
            ))}
          </div>
          <ul className="space-y-2.5">
            {items.map((v, i) => (
              <li key={v.id} className="flex items-start gap-3 text-sm">
                <span className="mt-0.5 w-4 h-4 shrink-0 rounded border border-primary-600 bg-primary-600" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-foreground leading-snug">
                    {i === 0 ? t.rich('bundle.thisItem', { b: chunks => <span className="font-semibold">{chunks}</span>, name: v.name }) : v.name}
                  </p>
                  <span className="font-semibold text-foreground">{v.price.formatted}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="ui-card lg:w-64 shrink-0 rounded-lg border border-border-default bg-surface p-4">
          <p className="text-sm text-foreground-secondary">{t('bundle.total', { count: items.length })}</p>
          <p className="text-2xl font-bold text-primary-600 dark:text-primary-400">{money(total, f.money).formatted}</p>
          <span role="presentation" className="ui-btn mt-3 w-full inline-flex items-center justify-center bg-primary-600 text-white px-4 py-2.5 rounded-lg text-sm font-semibold">
            {t('bundle.addSelected')}
          </span>
        </div>
      </div>
    </section>
  )
}
