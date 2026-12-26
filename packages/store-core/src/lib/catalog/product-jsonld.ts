import { humanizeLabel } from '@/lib/shared/format'
import { specValues } from '@/lib/catalog/product-specs'
import { resolveReturnPolicy } from '@/lib/catalog/return-policy-rules'
import { asSmallestBuy } from '@/lib/catalog/smallest-buy'
import { linkSku, withSubOptionOnOffer } from '@/lib/catalog/sub-option-on-offer'

// schema.org Product fields from the catalogue columns, shared by the storefront and business PDPs.

const CONDITION: Record<string, string> = {
  new: 'https://schema.org/NewCondition',
  refurbished: 'https://schema.org/RefurbishedCondition',
  used: 'https://schema.org/UsedCondition',
  open_box: 'https://schema.org/UsedCondition',
}

export const itemConditionLd = (p: any) => CONDITION[p?.condition] ?? CONDITION.new

const availabilityLd = (stockStatus: unknown) => (stockStatus !== 'Out of Stock' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock')

/** What the page at `url` offers: each option, else the product itself, at the price of the smallest amount that can be bought. */
export function offersLd(product: any, o: { url: string; currency: string; returns?: Record<string, unknown> }): Record<string, unknown> {
  const p = asSmallestBuy(withSubOptionOnOffer(product))
  const terms = { itemCondition: itemConditionLd(p), ...(o.returns && { hasMerchantReturnPolicy: o.returns }) }
  if (!p.has_variants || !p.product_variants?.length) {
    return { '@type': 'Offer', sku: p.sku, price: Number(p.base_price), priceCurrency: o.currency, availability: availabilityLd(p.stock_status), ...terms, url: o.url }
  }
  const offers = p.product_variants.map((v: any) => ({
    '@type': 'Offer',
    name: v.variant_name,
    sku: v.sku,
    ...(v.mpn && { mpn: v.mpn }),
    ...(v.gtin && { gtin: v.gtin }),
    price: v.price != null ? Number(v.price) : undefined,
    priceCurrency: o.currency,
    availability: availabilityLd(v.stock_status),
    ...terms,
    url: `${o.url}?sku=${encodeURIComponent(linkSku(v))}`,
  }))
  const prices: number[] = offers.map((x: any) => x.price).filter((n: number) => n > 0)
  return {
    '@type': 'AggregateOffer',
    offerCount: offers.length,
    ...(prices.length && { lowPrice: Math.min(...prices), highPrice: Math.max(...prices), priceCurrency: o.currency }),
    offers,
  }
}

const prop = (name: string, value: unknown) => {
  const v = value == null ? '' : String(value).trim()
  return v ? { '@type': 'PropertyValue', name, value: v.slice(0, 500) } : null
}

/** model, manufacturer, colour, origin and the spec table as additionalProperty. */
export function productExtrasLd(p: any): Record<string, unknown> {
  const props = [
    prop('Series', p.series),
    prop('Pack size', p.pack_size),
    Number(p.net_quantity) > 0 ? prop('Net quantity', `${Number(p.net_quantity)} ${p.net_quantity_unit ?? ''}`.trim()) : null,
    Number(p.warranty_months) > 0 ? prop('Warranty', `${Number(p.warranty_months)} months${p.warranty_type ? ` (${p.warranty_type})` : ''}`) : null,
    prop("What's in the box", String(p.in_the_box ?? '').split(/\n+/).map(l => l.trim()).filter(Boolean).join(', ')),
  ]
  if (p.specifications && typeof p.specifications === 'object' && !Array.isArray(p.specifications)) {
    for (const [k, v] of Object.entries(p.specifications).slice(0, 30)) props.push(prop(humanizeLabel(k), specValues(v).join(', ')))
  }
  const additionalProperty = props.filter(Boolean)
  return {
    ...(p.model_number && { model: p.model_number }),
    ...(p.manufacturer_name && { manufacturer: { '@type': 'Organization', name: p.manufacturer_name } }),
    ...(p.color && { color: p.color }),
    ...(p.material && { material: p.material }),
    ...(p.country_of_origin && { countryOfOrigin: { '@type': 'Country', name: p.country_of_origin } }),
    ...(additionalProperty.length > 0 && { additionalProperty }),
  }
}

/**
 * The offer's return policy: the product's own window, else its brand's, else its category's. `country`: the store's
 * (ISO 3166-1 alpha-2). With `minDays` (minReturnDays, for shoppers) it is the page's own rule, with that many days at least.
 */
export function returnPolicyLd(p: any, country = 'IN', minDays = 0): Record<string, unknown> | undefined {
  const page = minDays > 0 ? resolveReturnPolicy({ productReturnWindowDays: p?.return_window_days, brand: p?.brands, category: p?.categories, minReturnDays: minDays }) : null
  const allowed = page ? page.return_allowed : p?.categories?.return_allowed !== false && p?.brands?.return_allowed !== false
  if (!allowed) return { '@type': 'MerchantReturnPolicy', applicableCountry: country, returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted' }
  const days = page ? page.return_window_days : [p?.return_window_days, p?.brands?.return_window_days, p?.categories?.return_window_days].map(Number).find(n => n > 0)
  if (!days) return undefined
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: country,
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: days,
  }
}
