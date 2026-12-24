import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { server } from '../../helpers/next-intl'
import {
  MalformedFieldError,
  ProductValidationError,
  duplicateSkuMsg,
  friendlyProductDbMsg,
  gstMsg,
  priceMsgs,
  productErrorText,
  publishShippingMsg,
  skuConflictMsg,
  storedProductPublishMsgs,
  variantSkuCollisionMsg,
} from '@/lib/catalog/product-validation'
import { distinctMsgs, msgEnglish, msgText, productScope, type ProductMsg } from '@/lib/catalog/product-msg'

const LOCALES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu']
const MESSAGES = path.resolve(__dirname, '../../../../i18n/messages')

const exec = (...responses: any[][]) => {
  let i = 0
  return { query: vi.fn(async () => ({ rows: responses[i++] ?? [] })) }
}
const ship = { isDigital: false, hasVariants: true, product: {} as any }
const commerce = () => server.getTranslations('admin.commerce')

// One message for every key the product form helpers can raise.
async function everyMessage(): Promise<ProductMsg[]> {
  const out: ProductMsg[] = []
  const push = (m: ProductMsg | null | undefined) => {
    if (m) out.push(m)
  }
  for (const field of ['price', 'mrp', 'priceExGst', 'mrpExGst', 'cost'] as const) {
    push(priceMsgs(productScope.pricing(), { [field]: 'abc' })[0])
    push(priceMsgs(undefined, { [field]: -1 })[0])
    push(priceMsgs(undefined, { [field]: 1e12 })[0])
  }
  push(priceMsgs(undefined, { discountPct: 120 })[0])
  push(priceMsgs(undefined, {}, { requirePrice: true })[0])
  push(priceMsgs(productScope.variant('Red'), { price: 200, mrp: 100 })[0])
  push(priceMsgs(productScope.subVariant('S', 'Blue'), { priceExGst: 200, mrpExGst: 100 })[0])
  for (const scope of [productScope.pricing(), productScope.variant('Red'), productScope.subVariant('S'), productScope.subVariant('S', 'Blue')]) push(scope)
  push(gstMsg(7))
  push(publishShippingMsg({ ...ship, hasVariants: false, variants: [] }))
  push(publishShippingMsg({ ...ship, hasVariants: false, product: { weight_grams: 5, package_type: 'corrugated_box' }, variants: [] }))
  push(publishShippingMsg({ ...ship, variants: [{ label: 'Red', subVariants: [] }] }))
  push(publishShippingMsg({ ...ship, variants: [{ label: 'Red', subVariants: [{ label: 'S' }] }] }))
  push(publishShippingMsg({ ...ship, variants: [{ label: 'Red', weight_grams: 5, subVariants: [{ label: 'S', package_type: 'corrugated_box' }] }] }))
  push(publishShippingMsg({ ...ship, variants: [{ label: 'Red' }] }))
  push(publishShippingMsg({ ...ship, variants: [{ label: 'Red', weight_grams: 5, package_type: 'corrugated_box' }] }))
  push(duplicateSkuMsg([{ label: 'Red', sku: 'A' }, { label: 'red', sku: 'B' }, { label: 'Red', sku: 'a' }]))
  push(duplicateSkuMsg([{ label: 'Red', sku: 'A' }, { label: 'Blue', sku: 'a' }]))
  push(variantSkuCollisionMsg(['!!'], n => n))
  for (const kind of ['product', 'variant', 'sub-variant']) push(await skuConflictMsg(exec([{ kind, sku: 'A1', name: 'Drill' }]), { productSku: 'A1' }))
  const unique = (constraint: string, detail = 'Key (x)=(7) already exists.') => friendlyProductDbMsg({ code: '23505', constraint, detail })
  for (const c of ['products_sku_key', 'products_slug_key', 'product_variants_sku_key', 'product_sub_variants_sku_key', 'products_pkey']) push(unique(c))
  push(unique('other_key'))
  push(friendlyProductDbMsg({ code: '23505', constraint: 'other_key' }))
  push(friendlyProductDbMsg({ code: '23502', column: 'name' }))
  push(friendlyProductDbMsg({ code: '23503' }))
  push(friendlyProductDbMsg({ code: '22P02', message: 'invalid input syntax for type uuid: "x"' }))
  push(friendlyProductDbMsg({ code: '22P02', message: 'invalid input syntax for type numeric: "x"' }))
  push(friendlyProductDbMsg({ code: '22003' }))
  push(friendlyProductDbMsg({ code: '23514', constraint: 'digital_no_variants' }))
  push(friendlyProductDbMsg({ code: '23514', message: 'cycles' }))
  push(friendlyProductDbMsg({ code: '23514' }))
  for (const field of ['uploaded images', 'gallery images', 'image order', 'variants', 'suppliers', 'images to keep', 'specifications', 'stock assignment', 'something else']) push(new MalformedFieldError(field).msg)
  push((await storedProductPublishMsgs(exec([]), 'p1'))[0])
  return out
}

const catalogKeys = (tree: any, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([k, v]) => (v && typeof v === 'object' ? catalogKeys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
const lookup = (tree: any, dotted: string): string | undefined => dotted.split('.').reduce((n, k) => n?.[k], tree)
const has = (message: string, name: string) => message.includes(`{${name}}`) || message.includes(`{${name},`)

describe('msgText', () => {
  it('words a message from the catalog and falls back to its English when the key is missing', async () => {
    const t = await commerce()
    expect(msgText(t, { key: 'productValidation.db.outOfRange', text: 'x' })).toBe('A value is outside the allowed range.')
    expect(msgText(t, { key: 'productValidation.nope', text: 'Written as is' })).toBe('Written as is')
  })

  it('leads with the scope, each part worded on its own', async () => {
    const t = await commerce()
    const m = priceMsgs(productScope.subVariant('S', 'Blue'), { price: 200, mrp: 100 })[0]
    expect(msgEnglish(m)).toBe('Sub-variant "S" of "Blue": selling price (₹200) cannot be higher than MRP (₹100).')
    expect(msgText(t, m)).toBe(msgEnglish(m))
    expect(msgText(t, priceMsgs(productScope.pricing(), { cost: -1 })[0])).toBe('Pricing: cost price cannot be negative.')
  })

  it('keeps one message per distinct English text', () => {
    const a = gstMsg(7)!
    expect(distinctMsgs([a, { ...a }, publishShippingMsg({ ...ship, variants: [{ label: 'Red' }] })!])).toHaveLength(2)
  })
})

describe('message twins', () => {
  it('gstMsg words the allowed slabs', async () => {
    const t = await commerce()
    expect(gstMsg(18)).toBeNull()
    expect(msgText(t, gstMsg(7)!)).toBe('GST rate must be one of 0, 0.25, 3, 5, 12, 18, 28, 40%.')
  })

  it('priceMsgs words each field by its code', async () => {
    const t = await commerce()
    expect(msgText(t, priceMsgs(undefined, { priceExGst: 'abc' })[0])).toBe('selling price (ex. GST) must be a number.')
    expect(msgText(t, priceMsgs(undefined, { mrpExGst: 1e12 })[0])).toBe('MRP (ex. GST) is too large.')
    expect(msgText(t, priceMsgs(productScope.variant('Red'), { price: 200, mrp: 100 })[0])).toBe('Variant "Red": selling price (₹200) cannot be higher than MRP (₹100).')
  })

  it('every sentence equals the English the string helpers return', async () => {
    const t = await commerce()
    for (const m of await everyMessage()) expect(msgText(t, m)).toBe(msgEnglish(m))
  })

  it('productErrorText words a keyed error, a recognised DB error, and shows anything else as written', async () => {
    const t = await commerce()
    expect(productErrorText(t, ProductValidationError.from(gstMsg(7)!), 'fallback')).toBe('GST rate must be one of 0, 0.25, 3, 5, 12, 18, 28, 40%.')
    expect(productErrorText(t, new MalformedFieldError('variants'), 'fallback')).toBe('The form sent malformed data for "variants". Reload the page and try again.')
    expect(productErrorText(t, { code: '22003' }, 'fallback')).toBe('A number is too large. Check prices, weights and quantities.')
    expect(productErrorText(t, new Error('boom'), 'fallback')).toBe('boom')
    expect(productErrorText(t, {}, 'fallback')).toBe('fallback')
  })

  it('names an unknown malformed field by its own label', async () => {
    const t = await commerce()
    expect(msgText(t, new MalformedFieldError('something else').msg)).toBe('The form sent malformed data for "something else". Reload the page and try again.')
  })

  it('storedProductPublishMsgs words every problem blocking publish', async () => {
    const t = await commerce()
    const draft = { name: '', category_id: null, base_price: null, mrp: null, gst_percentage: 7, has_variants: false, is_digital: false, weight_grams: null }
    expect((await storedProductPublishMsgs(exec([draft]), 'p1')).map(m => msgText(t, m))).toEqual([
      'Product name is required.',
      'Category is required.',
      'GST rate must be one of 0, 0.25, 3, 5, 12, 18, 28, 40%.',
      'Pricing: selling price is required to publish.',
      'Shipping weight is required and must be greater than 0.',
    ])
    const withVariants = { ...draft, name: 'Drill', category_id: 'c1', gst_percentage: 18, has_variants: true }
    const msgs = await storedProductPublishMsgs(
      exec(
        [withVariants],
        [{ id: 'v1', variant_name: 'Red', price: 200, mrp: 100 }, { id: 'v2', variant_name: 'Blue', sub_variant_type_on: true }],
        [{ variant_id: 'v2', sub_variant_name: 'S', price: null, mrp: null }]
      ),
      'p1'
    )
    expect(msgs.map(m => msgText(t, m))).toEqual([
      'Variant "Red": selling price (₹200) cannot be higher than MRP (₹100).',
      'Sub-variant "S" of "Blue": selling price is required to publish.',
      'Shipping weight is required for variant "Red" and must be greater than 0.',
    ])
  })
})

describe('productValidation catalog', () => {
  it('has exactly the keys the helpers raise, in all nine languages', async () => {
    // Raised by the admin app for a store abroad, where the MRP is a list price (products/_lib/price-msgs.ts and its test).
    const abroad = ['aboveListPrice', 'negativeListPrice', 'notNumberListPrice', 'tooLargeListPrice'].map(k => `productValidation.price.${k}`)
    const used = new Set([...(await everyMessage()).map(m => m.key).filter(k => k.startsWith('productValidation.')), ...abroad])
    for (const locale of LOCALES) {
      const tree = JSON.parse(fs.readFileSync(path.join(MESSAGES, locale, 'admin.commerce.json'), 'utf8')).productValidation
      expect(new Set(catalogKeys(tree, 'productValidation.')), locale).toEqual(used)
    }
  })

  it('keeps every value the code passes as a placeholder in every language', async () => {
    const msgs = await everyMessage()
    for (const locale of LOCALES) {
      const tree = JSON.parse(fs.readFileSync(path.join(MESSAGES, locale, 'admin.commerce.json'), 'utf8'))
      for (const m of msgs) {
        const message = lookup(tree, m.key)
        expect(message, `${locale} ${m.key}`).toBeTypeOf('string')
        for (const name of Object.keys(m.values ?? {})) expect(has(message!, name), `${locale} ${m.key} {${name}}`).toBe(true)
      }
    }
  })

  it('words the six publish and draft route errors in all nine languages', () => {
    const keys = ['cannotPublishYet', 'failedToPublishDraft', 'failedToCreateDraft', 'autosaveFailed', 'failedToCreateDraftProduct', 'failedToDiscardDraft']
    for (const locale of LOCALES) {
      const tree = JSON.parse(fs.readFileSync(path.join(MESSAGES, locale, 'admin.api.json'), 'utf8'))
      for (const key of keys) expect(tree[key], `${locale} ${key}`).toBeTypeOf('string')
      expect(has(tree.cannotPublishYet, 'first'), locale).toBe(true)
    }
  })
})
