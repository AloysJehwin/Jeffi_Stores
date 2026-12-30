import type { EbayClient } from './client'

// What eBay asks of a category: its tree per site, suggested categories, required details (aspects) and
// allowed conditions. Taxonomy and Metadata allow 5,000 calls a day: the store keeps answers it confirmed.

type Obj = Record<string, any>
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])

export interface EbayCategory {
  id: string
  name: string
  /** Parents, top first. */
  path: string[]
}

export interface EbayAspect {
  name: string
  required: boolean
  /** Only eBay's listed values are accepted (SELECTION_ONLY). */
  selectionOnly: boolean
  multiple: boolean
  forVariations: boolean
  maxLength: number | null
  values: string[]
}

export async function categoryTreeId(app: EbayClient, site: string): Promise<string> {
  const r = await app.json({ api: 'taxonomy', path: '/commerce/taxonomy/v1/get_default_category_tree_id', query: { marketplace_id: site } })
  return String(r?.categoryTreeId ?? '')
}

/** eBay's suggestions for a product title (not offered in the Sandbox). */
export async function suggestCategories(app: EbayClient, treeId: string, q: string): Promise<EbayCategory[]> {
  const r = await app.json({ api: 'taxonomy', path: `/commerce/taxonomy/v1/category_tree/${encodeURIComponent(treeId)}/get_category_suggestions`, query: { q: q.slice(0, 350) } })
  return arr(r?.categorySuggestions).map(s => ({
    id: String(s.category?.categoryId ?? ''),
    name: String(s.category?.categoryName ?? ''),
    path: arr(s.categoryTreeNodeAncestors)
      .sort((a, b) => Number(a.categoryTreeNodeLevel) - Number(b.categoryTreeNodeLevel))
      .map(a => String(a.categoryName ?? '')),
  })).filter(c => c.id)
}

export function parseAspects(body: unknown): EbayAspect[] {
  return arr((body as Obj)?.aspects).map(a => {
    const c = a.aspectConstraint ?? {}
    return {
      name: String(a.localizedAspectName ?? ''),
      required: c.aspectRequired === true,
      selectionOnly: c.aspectMode === 'SELECTION_ONLY',
      multiple: c.itemToAspectCardinality === 'MULTI',
      forVariations: c.aspectEnabledForVariations === true,
      maxLength: Number(c.aspectMaxLength) > 0 ? Number(c.aspectMaxLength) : null,
      values: arr(a.aspectValues).map(v => String(v.localizedValue ?? '')).filter(Boolean),
    }
  }).filter(a => a.name)
}

export async function categoryAspects(app: EbayClient, treeId: string, categoryId: string): Promise<EbayAspect[]> {
  return parseAspects(await app.json({ api: 'taxonomy', path: `/commerce/taxonomy/v1/category_tree/${encodeURIComponent(treeId)}/get_item_aspects_for_category`, query: { category_id: categoryId } }))
}

/** Conditions a category allows, as eBay's enum names the Inventory API takes (NEW, USED_EXCELLENT, …). */
export async function categoryConditions(app: EbayClient, site: string, categoryId: string): Promise<{ id: string; name: string }[]> {
  const r = await app.json({ api: 'metadata', path: `/sell/metadata/v1/marketplace/${site}/get_item_condition_policies`, query: { filter: `categoryIds:{${categoryId}}` } })
  const policy = arr(r?.itemConditionPolicies)[0]
  return arr(policy?.itemConditions).map(c => ({ id: String(c.conditionId ?? ''), name: String(c.conditionDescription ?? '') })).filter(c => c.id)
}

/** eBay's condition ids to the Inventory API's names (the documented table). */
export const CONDITION_BY_ID: Record<string, string> = {
  '1000': 'NEW',
  '1500': 'NEW_OTHER',
  '1750': 'NEW_WITH_DEFECTS',
  '2000': 'CERTIFIED_REFURBISHED',
  '2010': 'EXCELLENT_REFURBISHED',
  '2020': 'VERY_GOOD_REFURBISHED',
  '2030': 'GOOD_REFURBISHED',
  '2500': 'SELLER_REFURBISHED',
  '2750': 'LIKE_NEW',
  '3000': 'USED_EXCELLENT',
  '4000': 'USED_VERY_GOOD',
  '5000': 'USED_GOOD',
  '6000': 'USED_ACCEPTABLE',
  '7000': 'FOR_PARTS_OR_NOT_WORKING',
}

export interface SitePolicy {
  id: string
  name: string
  /** Marked the default at eBay for ordinary goods. */
  isDefault?: boolean
}

export interface SitePolicies {
  payment: SitePolicy[]
  return: SitePolicy[]
  fulfillment: SitePolicy[]
}

/** The business policies the owner made at eBay for a site, to choose from. */
export async function sitePolicies(client: EbayClient, site: string): Promise<SitePolicies> {
  const read = async (kind: string, list: string, id: string) => {
    const r = await client.json({ api: 'account', path: `/sell/account/v1/${kind}`, query: { marketplace_id: site } })
    return arr(r?.[list])
      .map(p => ({ id: String(p[id] ?? ''), name: String(p.name ?? ''), isDefault: arr(p.categoryTypes).some(c => c.default === true && c.name !== 'MOTORS_VEHICLES') }))
      .filter(p => p.id)
  }
  const [payment, ret, fulfillment] = await Promise.all([
    read('payment_policy', 'paymentPolicies', 'paymentPolicyId'),
    read('return_policy', 'returnPolicies', 'returnPolicyId'),
    read('fulfillment_policy', 'fulfillmentPolicies', 'fulfillmentPolicyId'),
  ])
  return { payment, return: ret, fulfillment }
}

/** Saves the place the goods lie; 409 means it exists already, which is fine. */
export async function ensureLocation(
  client: EbayClient,
  key: string,
  address: { addressLine1: string; city: string; stateOrProvince?: string; postalCode: string; country: string },
  name: string
): Promise<void> {
  try {
    await client.json({ api: 'inventory', path: `/sell/inventory/v1/location/${encodeURIComponent(key)}`, method: 'POST', body: { location: { address }, name, locationTypes: ['WAREHOUSE'], merchantLocationStatus: 'ENABLED' } })
  } catch (e: any) {
    if (e?.status !== 409) throw e
  }
}
