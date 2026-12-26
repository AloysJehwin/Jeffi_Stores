import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks — must be declared before any imports that transitively use them
// ---------------------------------------------------------------------------

vi.mock('@/lib/shared/db', () => ({
  queryMany: vi.fn(),
  queryOne: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/catalog/gst', () => ({
  isInterState: vi.fn().mockReturnValue(false),
  calculateGST: vi.fn().mockImplementation((price: number, rate: number, isIGST: boolean) => {
    if (rate <= 0) return { taxableAmount: price, cgst: 0, sgst: 0, igst: 0, totalTax: 0 }
    const taxable = Math.round((price / (1 + rate / 100)) * 100) / 100
    const totalTax = Math.round((price - taxable) * 100) / 100
    if (isIGST) return { taxableAmount: taxable, cgst: 0, sgst: 0, igst: totalTax, totalTax }
    const half = Math.round((totalTax / 2) * 100) / 100
    return { taxableAmount: taxable, cgst: half, sgst: Math.round((totalTax - half) * 100) / 100, igst: 0, totalTax }
  }),
  round2: (n: number) => Math.round(n * 100) / 100,
}))

vi.mock('@/lib/documents/invoice', () => ({
  createDraftInvoice: vi.fn(),
}))

vi.mock('@/lib/shipping/shipping-rate', () => ({
  computeShippingRate: vi.fn(),
}))

vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: vi.fn() }))

// A plain function, so resetAllMocks leaves it alone; a test sets `current` for another store.
const region = vi.hoisted(() => ({
  india: { country: 'IN', currency: 'INR', timeZone: 'Asia/Kolkata', taxRegime: 'in_gst', fyStartMonth: 4, isIndia: true },
  current: null as null | Record<string, unknown>,
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => region.current ?? region.india }))

import {
  loadActiveCart,
  cartLineUnitPrice,
  cartItemsForHash,
  cartSubtotal,
  cartTaxAmount,
  resolveBuyNowItem,
  validateCouponForUser,
  loadAddress,
  getMinOrderAmount,
  quoteShipping,
  findExistingUnpaidRazorpayOrder,
  commitOrder,
  type CartLine,
} from '@/lib/orders/order-commit'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { computeShippingRate } from '@/lib/shipping/shipping-rate'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { defaultsForCountry } from '@/lib/region/store-region'
import { resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import { getBusinessValues } from '@/lib/catalog/site-controls'

const mockComputeShippingRate = vi.mocked(computeShippingRate)
const mockQueryMany = vi.mocked(queryMany)
const mockQueryOne = vi.mocked(queryOne)
const mockWithTransaction = vi.mocked(withTransaction)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCartLine(overrides: Partial<CartLine> = {}): CartLine {
  return {
    product_id: 'prod-1',
    variant_id: null,
    sub_variant_id: null,
    quantity: 2,
    price_at_addition: 100,
    buy_mode: 'unit',
    buy_unit: null,
    products: {
      id: 'prod-1',
      name: 'Widget',
      sku: 'WID-001',
      base_price: 100,
      price_ex_gst: null,
      gst_percentage: '18',
      hsn_code: '8501',
      category_id: null,
      mrp: null,
      extra_delivery_days: null,
    },
    variant: null,
    sub_variant: null,
    ...overrides,
  }
}

function makeAddress(overrides: Record<string, any> = {}) {
  return {
    id: 'addr-1',
    user_id: 'user-1',
    full_name: 'Test User',
    phone: '9999999999',
    address_line1: '123 Main St',
    address_line2: null,
    landmark: null,
    city: 'Raipur',
    state: 'Chhattisgarh',
    postal_code: '492001',
    country: 'India',
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// loadActiveCart
// ---------------------------------------------------------------------------

describe('loadActiveCart', () => {
  beforeEach(() => vi.resetAllMocks())

  it('calls queryMany with the user id and returns rows', async () => {
    const lines: CartLine[] = [makeCartLine()]
    mockQueryMany.mockResolvedValue(lines)
    const result = await loadActiveCart('user-1')
    expect(mockQueryMany).toHaveBeenCalledOnce()
    expect(mockQueryMany.mock.calls[0][1]).toEqual(['user-1'])
    expect(result).toBe(lines)
  })

  it('returns empty array when cart is empty', async () => {
    mockQueryMany.mockResolvedValue([])
    const result = await loadActiveCart('user-1')
    expect(result).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// cartLineUnitPrice
// ---------------------------------------------------------------------------

describe('cartLineUnitPrice', () => {
  it('GST on: returns price_at_addition when positive', () => {
    const item = makeCartLine({ price_at_addition: 250 })
    expect(cartLineUnitPrice(item, true)).toBe(250)
  })

  it('GST on: falls back to products.base_price when price_at_addition is 0', () => {
    const item = makeCartLine({ price_at_addition: 0 })
    expect(cartLineUnitPrice(item, true)).toBe(100)
  })

  it('GST off: uses sub_variant price_ex_gst first in fallback chain', () => {
    const item = makeCartLine({
      price_at_addition: 0,
      sub_variant: { id: 'sv-1', sub_variant_name: 'S', sku: null, price: 80, price_ex_gst: 70, mrp: null },
    })
    expect(cartLineUnitPrice(item, false)).toBe(70)
  })

  it('GST off: uses variant price_ex_gst when sub_variant is absent', () => {
    const item = makeCartLine({
      price_at_addition: 0,
      variant: { id: 'v-1', variant_name: 'Red', sku: 'RED', price: 90, price_ex_gst: 85, mrp: null },
    })
    expect(cartLineUnitPrice(item, false)).toBe(85)
  })

  it('GST off: uses products.price_ex_gst when variant absent', () => {
    const item = makeCartLine({
      price_at_addition: 0,
      products: { ...makeCartLine().products, price_ex_gst: 95, base_price: 110 },
    })
    expect(cartLineUnitPrice(item, false)).toBe(95)
  })

  it('GST off: falls back to sub_variant.price when price_ex_gst is null', () => {
    const item = makeCartLine({
      price_at_addition: 0,
      sub_variant: { id: 'sv-1', sub_variant_name: 'S', sku: null, price: 80, price_ex_gst: null, mrp: null },
      products: { ...makeCartLine().products, price_ex_gst: null },
    })
    expect(cartLineUnitPrice(item, false)).toBe(80)
  })

  it('GST off: falls back to variant.price when price_ex_gst fields are null', () => {
    const item = makeCartLine({
      price_at_addition: 0,
      variant: { id: 'v-1', variant_name: 'Blue', sku: 'BLU', price: 75, price_ex_gst: null, mrp: null },
      products: { ...makeCartLine().products, price_ex_gst: null },
    })
    expect(cartLineUnitPrice(item, false)).toBe(75)
  })
})

// ---------------------------------------------------------------------------
// cartItemsForHash
// ---------------------------------------------------------------------------

describe('cartItemsForHash', () => {
  it('maps cart lines to DraftCartItem shape', () => {
    const items = [makeCartLine({ quantity: 3, price_at_addition: 50 })]
    const result = cartItemsForHash(items)
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({
      productId: 'prod-1',
      variantId: null,
      subVariantId: null,
      quantity: 3,
      buyMode: 'unit',
      buyUnit: null,
      priceAtAddition: 50,
      addonIds: [],
    })
  })

  it('handles multiple items', () => {
    const items = [makeCartLine(), makeCartLine({ product_id: 'prod-2', quantity: 1 })]
    expect(cartItemsForHash(items)).toHaveLength(2)
  })

  it('returns empty array for empty input', () => {
    expect(cartItemsForHash([])).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// cartSubtotal
// ---------------------------------------------------------------------------

describe('cartSubtotal', () => {
  it('sums price * quantity for each item', () => {
    const items = [
      makeCartLine({ price_at_addition: 100, quantity: 2 }),
      makeCartLine({ price_at_addition: 50, quantity: 3 }),
    ]
    expect(cartSubtotal(items, true)).toBe(350)
  })

  it('returns 0 for empty cart', () => {
    expect(cartSubtotal([], true)).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// cartTaxAmount
// ---------------------------------------------------------------------------

describe('cartTaxAmount', () => {
  it('calculates tax as inclusive portion of each line total', () => {
    // line: 100 * 2 = 200, gst 18% → tax = 200 - 200/1.18 ≈ 30.51
    const items = [makeCartLine({ price_at_addition: 100, quantity: 2 })]
    const tax = cartTaxAmount(items, true)
    expect(tax).toBeCloseTo(200 - 200 / 1.18, 1)
  })

  it('returns 0 tax when gst_percentage is 0', () => {
    const item = makeCartLine({
      price_at_addition: 100,
      quantity: 1,
      products: { ...makeCartLine().products, gst_percentage: '0' },
    })
    expect(cartTaxAmount([item], true)).toBe(0)
  })

  it('returns 0 for empty array', () => {
    expect(cartTaxAmount([], true)).toBe(0)
  })

  it('handles null gst_percentage', () => {
    const item = makeCartLine({
      price_at_addition: 100,
      quantity: 1,
      products: { ...makeCartLine().products, gst_percentage: null },
    })
    expect(cartTaxAmount([item], true)).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// resolveBuyNowItem
// ---------------------------------------------------------------------------

describe('resolveBuyNowItem', () => {
  beforeEach(() => vi.resetAllMocks())

  it('returns error when productId is missing', async () => {
    const result = await resolveBuyNowItem({ productId: '', qty: 1 })
    expect(result).toEqual({ ok: false, error: 'productId required' })
  })

  it('returns error for qty <= 0', async () => {
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 0 })
    expect(result).toEqual({ ok: false, error: 'Invalid qty' })
  })

  it('returns error for qty > 10000', async () => {
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 10001 })
    expect(result).toEqual({ ok: false, error: 'Invalid qty' })
  })

  it('rejects a non-piece unit for a digital product', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100, is_digital: true })
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 1, buyMode: 'box', buyUnit: 'box' })
    expect(result).toEqual({ ok: false, error: 'Digital products sell as 1 pc' })
  })

  it('resolves a digital product as one plain piece', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100, is_digital: true })
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 3, buyMode: 'pcs', buyUnit: 'pcs' })
    expect(result).toMatchObject({ ok: true, item: { qty: 1, buyMode: 'unit', buyUnit: null, price: 100 } })
    expect(mockQueryOne).toHaveBeenCalledTimes(1) // no unit-factor lookup
  })

  it('returns error when product not found', async () => {
    mockQueryOne.mockResolvedValueOnce(null)
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 1 })
    expect(result).toEqual({ ok: false, error: 'Product not found or inactive' })
  })

  it('returns error when product is inactive', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: false, base_price: 100 })
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 1 })
    expect(result).toEqual({ ok: false, error: 'Product not found or inactive' })
  })

  it('returns error when variant not found', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100 }).mockResolvedValueOnce(null)
    const result = await resolveBuyNowItem({ productId: 'p1', variantId: 'v1', qty: 1 })
    expect(result).toEqual({ ok: false, error: 'Variant not found' })
  })

  it('returns error when sub-variant not found', async () => {
    mockQueryOne
      .mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100 })
      .mockResolvedValueOnce({ id: 'v1', price: 90 })
      .mockResolvedValueOnce(null)
    const result = await resolveBuyNowItem({ productId: 'p1', variantId: 'v1', subVariantId: 'sv1', qty: 1 })
    expect(result).toEqual({ ok: false, error: 'Sub-variant not found' })
  })

  it('returns resolved item using base_price when no variant', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 200 })
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 2 })
    expect(result).toEqual({
      ok: true,
      item: {
        productId: 'p1',
        variantId: null,
        subVariantId: null,
        qty: 2,
        buyMode: 'unit',
        buyUnit: null,
        price: 200,
        isDigital: false,
        addonIds: [],
      },
    })
  })

  it('caps a digital product at qty 1 and flags it', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 499, is_digital: true })
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 3 })
    expect(result).toMatchObject({ ok: true, item: { qty: 1, isDigital: true, price: 499 } })
  })

  it('uses variant price when variant present', async () => {
    mockQueryOne
      .mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100 })
      .mockResolvedValueOnce({ id: 'v1', price: 150 })
    const result = await resolveBuyNowItem({ productId: 'p1', variantId: 'v1', qty: 1 })
    expect(result).toMatchObject({ ok: true, item: { price: 150, variantId: 'v1' } })
  })

  it('uses sub-variant price when sub-variant present', async () => {
    mockQueryOne
      .mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100 })
      .mockResolvedValueOnce({ id: 'v1', price: 150 })
      .mockResolvedValueOnce({ id: 'sv1', price: 130 })
    const result = await resolveBuyNowItem({ productId: 'p1', variantId: 'v1', subVariantId: 'sv1', qty: 1 })
    expect(result).toMatchObject({ ok: true, item: { price: 130, subVariantId: 'sv1' } })
  })

  it('a sub-option alone brings its option, whose price and units hold for it', async () => {
    mockQueryOne
      .mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100 })
      .mockResolvedValueOnce({ id: 'sv1', variant_id: 'v1', price: null })
      .mockResolvedValueOnce({ id: 'v1', price: 150 })
    mockQueryMany.mockResolvedValueOnce([{ product_id: 'p1', variant_id: 'v1', sub_variant_id: null, unit: 'box', factor: '10' }])
    const result = await resolveBuyNowItem({ productId: 'p1', subVariantId: 'sv1', qty: 1 })
    expect(result).toMatchObject({ ok: true, item: { price: 1500, variantId: 'v1', subVariantId: 'sv1', buyMode: 'box' } })
    expect(mockQueryOne.mock.calls[1]![1]).toEqual(['sv1', 'p1', null])
  })

  it('applies unit factor when buyMode is not "unit"', async () => {
    mockQueryOne
      .mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 100 })
      .mockResolvedValueOnce({ id: 'v1', price: 100 })
    mockQueryMany.mockResolvedValueOnce([{ product_id: 'p1', variant_id: null, sub_variant_id: null, unit: 'dozen', factor: '12' }])
    const result = await resolveBuyNowItem({ productId: 'p1', variantId: 'v1', qty: 1, buyMode: 'dozen' })
    expect(result).toMatchObject({ ok: true, item: { price: 1200 } })
  })

  it('returns error when resolved price is <= 0', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 0 })
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 1 })
    expect(result).toEqual({ ok: false, error: 'Could not resolve price for this product' })
  })

  it('rounds price to 2 decimal places', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'p1', is_active: true, base_price: 33.333 })
    const result = await resolveBuyNowItem({ productId: 'p1', qty: 1 })
    expect(result).toMatchObject({ ok: true, item: { price: 33.33 } })
  })
})

// ---------------------------------------------------------------------------
// validateCouponForUser
// ---------------------------------------------------------------------------

describe('validateCouponForUser', () => {
  beforeEach(() => vi.resetAllMocks())

  function makeCoupon(overrides: Record<string, any> = {}) {
    return {
      id: 'coup-1',
      discount_type: 'flat',
      discount_value: 50,
      min_purchase_amount: null,
      max_discount_amount: null,
      usage_limit: null,
      usage_limit_per_user: null,
      times_used: 0,
      valid_from: null,
      valid_until: null,
      is_active: true,
      generated_for_user_id: null,
      ...overrides,
    }
  }

  it('returns inactive when coupon not found', async () => {
    mockQueryOne.mockResolvedValueOnce(null)
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'inactive' })
  })

  it('returns inactive when coupon is_active=false', async () => {
    mockQueryOne.mockResolvedValueOnce(makeCoupon({ is_active: false }))
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'inactive' })
  })

  it('returns not_assigned_to_user when generated_for_user_id does not match', async () => {
    mockQueryOne.mockResolvedValueOnce(makeCoupon({ generated_for_user_id: 'other-user' }))
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'not_assigned_to_user' })
  })

  it('allows when generated_for_user_id matches', async () => {
    mockQueryOne.mockResolvedValueOnce(makeCoupon({ generated_for_user_id: 'u1' })).mockResolvedValueOnce({ cnt: '0' }) // eligible list count = 0
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 200 })
    expect(r.ok).toBe(true)
    expect(r.appliedDiscount).toBe(50)
  })

  it('returns not_assigned_to_user when eligible list exists but user not in it', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon())
      .mockResolvedValueOnce({ cnt: '2' }) // eligible count > 0
      .mockResolvedValueOnce({ cnt: '0' }) // user not in list
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'not_assigned_to_user' })
  })

  it('allows when eligible list exists and user is in it', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon())
      .mockResolvedValueOnce({ cnt: '1' }) // eligible list non-empty
      .mockResolvedValueOnce({ cnt: '1' }) // user in list
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 200 })
    expect(r.ok).toBe(true)
  })

  it('returns not_yet_valid when valid_from is in the future', async () => {
    const future = new Date(Date.now() + 86400_000).toISOString()
    mockQueryOne.mockResolvedValueOnce(makeCoupon({ valid_from: future })).mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'not_yet_valid' })
  })

  it('returns expired when valid_until is in the past', async () => {
    const past = new Date(Date.now() - 86400_000).toISOString()
    mockQueryOne.mockResolvedValueOnce(makeCoupon({ valid_until: past })).mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'expired' })
  })

  it('returns global_limit_reached when usage_limit hit', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon({ usage_limit: 10, times_used: 10 }))
      .mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'global_limit_reached' })
  })

  it('returns per_user_limit_reached when user has used coupon too many times', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon({ usage_limit_per_user: 1 }))
      .mockResolvedValueOnce({ cnt: '0' }) // eligible list
      .mockResolvedValueOnce({ cnt: '1' }) // per-user usage >= limit
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'per_user_limit_reached' })
  })

  it('returns below_min_purchase when subtotal is below minimum', async () => {
    mockQueryOne.mockResolvedValueOnce(makeCoupon({ min_purchase_amount: 500 })).mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 200 })
    expect(r).toEqual({ appliedDiscount: 0, ok: false, reason: 'below_min_purchase' })
  })

  it('applies flat discount correctly', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon({ discount_type: 'flat', discount_value: 30 }))
      .mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 30, ok: true })
  })

  it('applies percentage discount correctly', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon({ discount_type: 'percentage', discount_value: 10 }))
      .mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 200 })
    expect(r).toEqual({ appliedDiscount: 20, ok: true })
  })

  it('caps percentage discount to max_discount_amount', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon({ discount_type: 'percentage', discount_value: 50, max_discount_amount: 40 }))
      .mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 200 })
    expect(r).toEqual({ appliedDiscount: 40, ok: true })
  })

  it('caps discount to subtotal amount', async () => {
    mockQueryOne
      .mockResolvedValueOnce(makeCoupon({ discount_type: 'flat', discount_value: 500 }))
      .mockResolvedValueOnce({ cnt: '0' })
    const r = await validateCouponForUser({ couponId: 'c1', userId: 'u1', subtotal: 100 })
    expect(r).toEqual({ appliedDiscount: 100, ok: true })
  })
})

// ---------------------------------------------------------------------------
// loadAddress
// ---------------------------------------------------------------------------

describe('loadAddress', () => {
  beforeEach(() => vi.resetAllMocks())

  it('calls queryOne with address and user id', async () => {
    const addr = makeAddress()
    mockQueryOne.mockResolvedValue(addr)
    const result = await loadAddress('user-1', 'addr-1')
    expect(mockQueryOne).toHaveBeenCalledWith(expect.stringContaining('addresses'), ['addr-1', 'user-1'])
    expect(result).toBe(addr)
  })

  it('returns null when address not found', async () => {
    mockQueryOne.mockResolvedValue(null)
    const result = await loadAddress('user-1', 'missing')
    expect(result).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// getMinOrderAmount
// ---------------------------------------------------------------------------

describe('getMinOrderAmount', () => {
  beforeEach(() => vi.resetAllMocks())

  it('returns parsed float from settings row', async () => {
    mockQueryOne.mockResolvedValue({ value: '250.50' })
    expect(await getMinOrderAmount()).toBe(250.5)
  })

  it('returns 0 when row is null', async () => {
    mockQueryOne.mockResolvedValue(null)
    expect(await getMinOrderAmount()).toBe(0)
  })

  it('returns 0 when value is non-numeric', async () => {
    mockQueryOne.mockResolvedValue({ value: 'abc' })
    expect(await getMinOrderAmount()).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// quoteShipping
// ---------------------------------------------------------------------------

describe('quoteShipping', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  function rate(overrides: Record<string, unknown>) {
    return {
      charge: 0,
      codFee: 0,
      totalCharge: 0,
      zone: '',
      source: 'fallback',
      chargedWeightGrams: 0,
      cartonCount: 0,
      serviceable: true,
      ...overrides,
    } as any
  }

  it('returns charge and codFee from successful response', async () => {
    mockComputeShippingRate.mockResolvedValue(rate({ charge: 50, codFee: 25, source: 'delhivery' }))
    const result = await quoteShipping({
      destinationPin: '492001',
      items: [{ productId: 'p1', quantity: 1 }],
      subtotal: 500,
      isCod: true,
    })
    expect(result).toEqual({ shipping: 50, codFee: 25 })
  })

  it('returns codFee 0 when response omits it', async () => {
    mockComputeShippingRate.mockResolvedValue(rate({ charge: 50, codFee: 0 }))
    const result = await quoteShipping({
      destinationPin: '492001',
      items: [{ productId: 'p1', quantity: 1 }],
      subtotal: 500,
    })
    expect(result).toEqual({ shipping: 50, codFee: 0 })
  })

  it('returns zeros when computeShippingRate reports unserviceable', async () => {
    mockComputeShippingRate.mockResolvedValue(
      rate({ charge: 0, codFee: 0, source: 'unserviceable', serviceable: false })
    )
    const result = await quoteShipping({
      destinationPin: '492001',
      items: [],
      subtotal: 0,
    })
    expect(result).toEqual({ shipping: 0, codFee: 0 })
  })

  it('returns zeros when computeShippingRate throws', async () => {
    mockComputeShippingRate.mockRejectedValue(new Error('no rate'))
    const result = await quoteShipping({
      destinationPin: '492001',
      items: [],
      subtotal: 0,
    })
    expect(result).toEqual({ shipping: 0, codFee: 0 })
  })

  it('returns 0 shipping when charge is negative', async () => {
    mockComputeShippingRate.mockResolvedValue(rate({ charge: -10 }))
    const result = await quoteShipping({ destinationPin: '492001', items: [], subtotal: 100 })
    expect(result.shipping).toBe(0)
  })

  it('returns 0 shipping when charge is not finite', async () => {
    mockComputeShippingRate.mockResolvedValue(rate({ charge: null }))
    const result = await quoteShipping({ destinationPin: '492001', items: [], subtotal: 100 })
    expect(result.shipping).toBe(0)
  })

  it('rounds charge to 2 decimal places', async () => {
    mockComputeShippingRate.mockResolvedValue(rate({ charge: 49.999 }))
    const result = await quoteShipping({ destinationPin: '492001', items: [], subtotal: 100 })
    expect(result.shipping).toBe(50)
  })

  describe('outside India', () => {
    const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    afterEach(() => {
      region.current = null
    })

    it('a country the zones refuse fails the quote, where India answers 0', async () => {
      mockComputeShippingRate.mockResolvedValue(rate({ serviceable: false, source: 'unserviceable', refusal: 'country' }))
      expect(await quoteShipping({ destinationPin: '492001', items: [], subtotal: 0 })).toEqual({ shipping: 0, codFee: 0 })
      region.current = GERMANY
      await expect(quoteShipping({ destinationPin: '94105', country: 'US', items: [], subtotal: 0 })).rejects.toMatchObject({
        name: 'ShippingRefused',
        reason: 'country',
      })
    })

    it('a parcel too heavy for its zone fails the quote', async () => {
      region.current = GERMANY
      mockComputeShippingRate.mockResolvedValue(rate({ serviceable: false, source: 'unserviceable', refusal: 'weight' }))
      await expect(quoteShipping({ destinationPin: '10115', country: 'DE', items: [], subtotal: 0 })).rejects.toMatchObject({ reason: 'weight' })
    })

    it('a failed quote fails the order instead of shipping free, where India answers 0', async () => {
      mockComputeShippingRate.mockRejectedValue(new Error('db down'))
      expect(await quoteShipping({ destinationPin: '492001', items: [], subtotal: 0 })).toEqual({ shipping: 0, codFee: 0 })
      region.current = GERMANY
      await expect(quoteShipping({ destinationPin: '10115', country: 'DE', items: [], subtotal: 0 })).rejects.toThrow('db down')
    })

    it('passes the address country to the rate and keeps a zone price of 0', async () => {
      region.current = GERMANY
      mockComputeShippingRate.mockResolvedValue(rate({ charge: 0, source: 'zone' }))
      expect(await quoteShipping({ destinationPin: '1010', country: 'AT', items: [], subtotal: 0 })).toEqual({ shipping: 0, codFee: 0 })
      expect(mockComputeShippingRate).toHaveBeenCalledWith(expect.objectContaining({ destinationPin: '1010', country: 'AT' }))
      mockComputeShippingRate.mockResolvedValue(rate({ charge: 9.905, source: 'zone' }))
      expect((await quoteShipping({ destinationPin: '1010', country: 'AT', items: [], subtotal: 0 })).shipping).toBe(9.91)
    })

    it('passes each line in the unit bought; the rate decides whether it counts', async () => {
      mockComputeShippingRate.mockResolvedValue(rate({ charge: 19.9, source: 'zone' }))
      await quoteShipping({ destinationPin: '10115', country: 'DE', items: [{ productId: 'p1', quantity: 1, buyUnit: 'box' }, { productId: 'p2', quantity: 2 }], subtotal: 0 })
      expect(mockComputeShippingRate.mock.calls.at(-1)![0].cartItems).toEqual([
        { productId: 'p1', variantId: null, subVariantId: null, quantity: 1, buyUnit: 'box' },
        { productId: 'p2', variantId: null, subVariantId: null, quantity: 2, buyUnit: null },
      ])
    })
  })
})

// ---------------------------------------------------------------------------
// findExistingUnpaidRazorpayOrder
// ---------------------------------------------------------------------------

describe('findExistingUnpaidRazorpayOrder', () => {
  beforeEach(() => vi.resetAllMocks())

  it('returns order when found', async () => {
    mockQueryOne.mockResolvedValue({ id: 'ord-1', order_number: 'ORD-123' })
    const r = await findExistingUnpaidRazorpayOrder('user-1')
    expect(r).toEqual({ id: 'ord-1', order_number: 'ORD-123' })
  })

  it('returns null when not found', async () => {
    mockQueryOne.mockResolvedValue(null)
    const r = await findExistingUnpaidRazorpayOrder('user-1')
    expect(r).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// commitOrder — cart mode
// ---------------------------------------------------------------------------

describe('commitOrder — cart mode', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockQueryMany.mockResolvedValue([])
  })

  function makeCartCommitInput(overrides: Record<string, any> = {}) {
    return {
      mode: 'cart' as const,
      userId: 'user-1',
      user: { email: 'test@example.com', phone: '9999999999', first_name: 'Test', last_name: 'User' },
      addressId: 'addr-1',
      notes: null,
      couponId: null,
      shippingAmount: 0,
      codFeeAmount: 0,
      paymentRecord: null,
      cartItems: [makeCartLine()],
      subtotal: 200,
      taxAmount: 30,
      appliedDiscount: 0,
      businessDiscountAmount: 0,
      ...overrides,
    }
  }

  function makeClient(orderRow = { id: 'ord-1', order_number: 'ORD-001', total_amount: '200', status: 'pending' }) {
    return {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [makeAddress()] }) // ensureAddressOnOrder
        .mockResolvedValueOnce({ rows: [] }) // digital-line lookup
        .mockResolvedValueOnce({ rows: [orderRow] }) // INSERT orders
        .mockResolvedValue({ rows: [] }), // subsequent queries
    }
  }

  it('returns the created order', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    const result = await commitOrder(makeCartCommitInput())
    expect(result).toMatchObject({ id: 'ord-1', order_number: 'ORD-001' })
  })

  it('refuses a digital cart line that carries a non-piece unit', async () => {
    const client = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [makeAddress()] })
        .mockResolvedValueOnce({ rows: [{ id: 'prod-1' }] }) // prod-1 is digital
        .mockResolvedValue({ rows: [] }),
    }
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    const input = makeCartCommitInput({
      cartItems: [makeCartLine({ buy_mode: 'box', buy_unit: 'box', quantity: 1 })],
      paymentRecord: { gatewayOrderId: 'o', paymentId: 'p', signature: 's', amountPaise: 20000 },
    })
    await expect(commitOrder(input)).rejects.toThrow('Digital products sell as 1 pc')
    expect(client.query).toHaveBeenCalledTimes(2) // nothing inserted
  })

  it('throws when address not found', async () => {
    const client = {
      query: vi.fn().mockResolvedValueOnce({ rows: [] }), // address not found
    }
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await expect(commitOrder(makeCartCommitInput())).rejects.toThrow('Address not found')
  })

  it('deletes cart items after order insert', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeCartCommitInput())

    const calls = client.query.mock.calls.map((c: any[]) => c[0] as string)
    expect(calls.some((sql: string) => sql.includes('DELETE FROM cart_items'))).toBe(true)
  })

  it('records coupon usage when couponId and appliedDiscount > 0', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeCartCommitInput({ couponId: 'coup-1', appliedDiscount: 20 }))

    const calls = client.query.mock.calls.map((c: any[]) => c[0] as string)
    expect(calls.some((sql: string) => sql.includes('INSERT INTO coupon_usage'))).toBe(true)
    expect(calls.some((sql: string) => sql.includes('UPDATE coupons SET times_used'))).toBe(true)
  })

  it('does NOT record coupon when appliedDiscount is 0', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeCartCommitInput({ couponId: 'coup-1', appliedDiscount: 0 }))

    const calls = client.query.mock.calls.map((c: any[]) => c[0] as string)
    expect(calls.some((sql: string) => sql.includes('INSERT INTO coupon_usage'))).toBe(false)
  })

  it('records payment when paymentRecord present', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(
      makeCartCommitInput({
        paymentRecord: { gatewayOrderId: 'rpay_ord_1', paymentId: 'rpay_pay_1', signature: 'sig', amountPaise: 20000 },
      })
    )

    const calls = client.query.mock.calls.map((c: any[]) => c[0] as string)
    expect(calls.some((sql: string) => sql.includes('INSERT INTO payments'))).toBe(true)
  })

  it('does NOT insert payment when paymentRecord is null', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeCartCommitInput({ paymentRecord: null }))

    const calls = client.query.mock.calls.map((c: any[]) => c[0] as string)
    expect(calls.some((sql: string) => sql.includes('INSERT INTO payments'))).toBe(false)
  })

  it('sets payment_status=paid and status=confirmed when paymentRecord provided', async () => {
    const client = makeClient({ id: 'ord-1', order_number: 'ORD-001', total_amount: '200', status: 'confirmed' })
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    const result = await commitOrder(
      makeCartCommitInput({
        paymentRecord: { gatewayOrderId: 'g1', paymentId: 'p1', signature: 's1', amountPaise: 20000 },
      })
    )

    expect(result.status).toBe('confirmed')
  })

  it('uses customer name as "Customer" when first/last name are null', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(
      makeCartCommitInput({
        user: { email: 'x@x.com', phone: null, first_name: null, last_name: null },
      })
    )

    const orderInsertCall = client.query.mock.calls[2]
    const params = orderInsertCall[1] as any[]
    expect(params[4]).toBe('Customer') // customerName param
  })

  it('computes total = subtotal - discount + shipping', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeCartCommitInput({ subtotal: 300, appliedDiscount: 50, shippingAmount: 25 }))

    const orderInsertCall = client.query.mock.calls[2]
    const params = orderInsertCall[1] as any[]
    // total_amount is at index 12 (business_discount_amount was inserted at index 9)
    expect(params[12]).toBe(275)
  })

  it('stores cod_fee_amount separately and adds it to the total', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(
      makeCartCommitInput({
        subtotal: 300,
        appliedDiscount: 50,
        shippingAmount: 25,
        codFeeAmount: 40,
      })
    )

    const orderInsertCall = client.query.mock.calls[2]
    const params = orderInsertCall[1] as any[]
    // cod_fee_amount is appended last, at index 25 (26th positional param)
    expect(params[25]).toBe(40)
    // total = 300 - 50 + 25 shipping + 40 cod fee = 315 (shipping_amount at index 11)
    expect(params[11]).toBe(25)
    expect(params[12]).toBe(315)
  })

  it('handles cart item with variant and sub_variant for product name', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    const cartItem = makeCartLine({
      variant: { id: 'v1', variant_name: 'Large', sku: 'V1', price: 100, price_ex_gst: null, mrp: null },
      sub_variant: { id: 'sv1', sub_variant_name: 'Red', sku: 'SV1', price: 90, price_ex_gst: null, mrp: null },
    })
    await commitOrder(makeCartCommitInput({ cartItems: [cartItem] }))

    const orderItemCall = client.query.mock.calls.find((c: any[]) =>
      (c[0] as string).includes('INSERT INTO order_items')
    )
    expect(orderItemCall).toBeDefined()
    const params = orderItemCall![1] as any[]
    // productName is at index 4
    expect(params[4]).toBe('Widget - Large - Red')
  })

  const paid = { gatewayOrderId: 'order_1', paymentId: 'pay_1', signature: 's', amountPaise: 20000 }
  const clicked = { gclid: 'Cj0KCQ', landing_path: '/p/widget', ts: Date.now() - 3_600_000 }

  it('queues a Google Ads conversion for a paid order that came from a click', async () => {
    mockWithTransaction.mockImplementation(async (fn: any) => fn(makeClient()))
    await commitOrder(makeCartCommitInput({ paymentRecord: paid, attribution: clicked, adsConsent: true }))
    expect(queueAdsConversion).toHaveBeenCalledWith('ord-1', clicked)
  })

  it('passes "no click" for a paid order without attribution, and skips unpaid orders', async () => {
    mockWithTransaction.mockImplementation(async (fn: any) => fn(makeClient()))
    await commitOrder(makeCartCommitInput({ paymentRecord: paid }))
    expect(queueAdsConversion).toHaveBeenCalledWith('ord-1', {})
    vi.mocked(queueAdsConversion).mockClear()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(makeClient()))
    await commitOrder(makeCartCommitInput({ attribution: clicked }))
    expect(queueAdsConversion).not.toHaveBeenCalled()
  })

  it('stamps the ads consent choice inside the order transaction', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    await commitOrder(makeCartCommitInput({ attribution: clicked, adsConsent: false }))
    const stamp = client.query.mock.calls.find((c: any[]) => String(c[0]).includes('SET gclid'))!
    expect(stamp[1][1]).toBe('Cj0KCQ')
    expect(stamp[1][11]).toBe(false)

    const bare = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(bare))
    await commitOrder(makeCartCommitInput({ adsConsent: true }))
    expect(bare.query.mock.calls.find((c: any[]) => String(c[0]).includes('SET ads_consent'))![1]).toEqual(['ord-1', true])
  })
})

// ---------------------------------------------------------------------------
// commitOrder — digital lines
// ---------------------------------------------------------------------------

describe('commitOrder — digital lines', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockQueryMany.mockResolvedValue([])
  })

  const PAID = { gatewayOrderId: 'g1', paymentId: 'p1', signature: 's1', amountPaise: 20000 }

  function makeInput(cartItems: CartLine[], paymentRecord: any = PAID) {
    return {
      mode: 'cart' as const,
      userId: 'user-1',
      user: { email: 't@x.com', phone: null, first_name: 'T', last_name: null },
      addressId: 'addr-1',
      notes: null,
      couponId: null,
      shippingAmount: 0,
      codFeeAmount: 0,
      paymentRecord,
      cartItems,
      subtotal: 200,
      taxAmount: 0,
      appliedDiscount: 0,
      businessDiscountAmount: 0,
    }
  }

  function makeClient(digitalIds: string[]) {
    return {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [makeAddress()] })
        .mockResolvedValueOnce({ rows: digitalIds.map(id => ({ id })) })
        .mockResolvedValueOnce({ rows: [{ id: 'ord-9', order_number: 'ORD-9', total_amount: '200', status: 'x' }] })
        .mockResolvedValue({ rows: [], rowCount: 0 }),
    }
  }

  const sqlOf = (client: any, frag: string) => client.query.mock.calls.filter((c: any[]) => String(c[0]).includes(frag))

  it('paid all-digital order → status granted with granted/delivered/confirmed stamps, no EDD', async () => {
    const client = makeClient(['prod-1'])
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeInput([makeCartLine()]))

    const [orderInsert] = sqlOf(client, 'INSERT INTO orders')
    expect(orderInsert[0]).toContain('confirmed_at, delivered_at, granted_at')
    expect(orderInsert[1][5]).toBe('granted')
    expect(orderInsert[1][6]).toBe('paid')
    expect(orderInsert[1][24]).toBeNull() // estimated_delivery_date
    expect(orderInsert[1][26]).toBe(true) // stamp flag

    const [itemInsert] = sqlOf(client, 'INSERT INTO order_items')
    expect(itemInsert[1].slice(20, 22)).toEqual([true, false]) // is_digital, is_returnable
    expect(sqlOf(client, 'INSERT INTO vault_entitlements')).toHaveLength(1)
  })

  it('paid mixed order stays confirmed; digital line snapshotted, physical returnable', async () => {
    const client = makeClient(['prod-1'])
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    const physical = makeCartLine({ product_id: 'prod-2', products: { ...makeCartLine().products, id: 'prod-2' } })
    await commitOrder(makeInput([makeCartLine(), physical]))

    const [orderInsert] = sqlOf(client, 'INSERT INTO orders')
    expect(orderInsert[1][5]).toBe('confirmed')
    expect(orderInsert[1][26]).toBe(false)
    const items = sqlOf(client, 'INSERT INTO order_items')
    expect(items[0][1].slice(20, 22)).toEqual([true, false])
    expect(items[1][1].slice(20, 22)).toEqual([false, true])
    expect(sqlOf(client, 'INSERT INTO vault_entitlements')).toHaveLength(1)
  })

  it('all-physical paid order does not touch entitlements', async () => {
    const client = makeClient([])
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeInput([makeCartLine()]))

    expect(sqlOf(client, 'INSERT INTO orders')[0][1][5]).toBe('confirmed')
    expect(sqlOf(client, 'INSERT INTO order_items')[0][1].slice(20, 22)).toEqual([false, true])
    expect(sqlOf(client, 'INSERT INTO vault_entitlements')).toHaveLength(0)
  })

  it('rejects an unpaid (COD/manual) commit with a digital line before inserting', async () => {
    const client = makeClient(['prod-1'])
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await expect(commitOrder(makeInput([makeCartLine()], null))).rejects.toThrow('Digital items must be paid online')
    expect(sqlOf(client, 'INSERT INTO orders')).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// commitOrder — buyNow mode
// ---------------------------------------------------------------------------

describe('commitOrder — buyNow mode', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockQueryMany.mockResolvedValue([])
  })

  function makeBuyNowInput(overrides: Record<string, any> = {}) {
    return {
      mode: 'buyNow' as const,
      userId: 'user-1',
      user: { email: 'test@example.com', phone: null, first_name: 'Jane', last_name: null },
      addressId: 'addr-1',
      notes: 'urgent',
      couponId: null,
      shippingAmount: 50,
      codFeeAmount: 0,
      paymentRecord: null,
      item: {
        productId: 'prod-1',
        variantId: null,
        subVariantId: null,
        qty: 1,
        buyMode: 'unit',
        buyUnit: null,
        price: 500,
      },
      product: { id: 'prod-1', name: 'Gadget', sku: 'GAD-001', gst_percentage: '12', hsn_code: '8502', mrp: null },
      variant: null,
      subVariant: null,
      subtotal: 500,
      taxAmount: 53.57,
      appliedDiscount: 0,
      businessDiscountAmount: 0,
      ...overrides,
    }
  }

  function makeClient(orderRow = { id: 'ord-2', order_number: 'ORD-002', total_amount: '550', status: 'pending' }) {
    return {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [makeAddress()] })
        .mockResolvedValueOnce({ rows: [] }) // digital-line lookup
        .mockResolvedValueOnce({ rows: [orderRow] })
        .mockResolvedValue({ rows: [] }),
    }
  }

  it('returns created order for buyNow mode', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    const result = await commitOrder(makeBuyNowInput())
    expect(result).toMatchObject({ id: 'ord-2', order_number: 'ORD-002' })
  })

  it('does NOT delete cart items in buyNow mode', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeBuyNowInput())

    const calls = client.query.mock.calls.map((c: any[]) => c[0] as string)
    expect(calls.some((sql: string) => sql.includes('DELETE FROM cart_items'))).toBe(false)
  })

  it('inserts single order_item for buyNow', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(makeBuyNowInput())

    const itemCalls = client.query.mock.calls.filter((c: any[]) => (c[0] as string).includes('INSERT INTO order_items'))
    expect(itemCalls).toHaveLength(1)
  })

  it('handles buyNow with variant and subVariant for naming', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(
      makeBuyNowInput({
        variant: { id: 'v1', variant_name: 'XL', sku: 'V1' },
        subVariant: { id: 'sv1', sub_variant_name: 'Blue', sku: null },
      })
    )

    const orderItemCall = client.query.mock.calls.find((c: any[]) =>
      (c[0] as string).includes('INSERT INTO order_items')
    )
    expect(orderItemCall).toBeDefined()
    const params = orderItemCall![1] as any[]
    expect(params[4]).toBe('Gadget - XL - Blue')
  })

  it('handles buyNow with variant only (no subVariant)', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(
      makeBuyNowInput({
        variant: { id: 'v1', variant_name: 'Medium', sku: 'V1' },
        subVariant: null,
      })
    )

    const orderItemCall = client.query.mock.calls.find((c: any[]) =>
      (c[0] as string).includes('INSERT INTO order_items')
    )
    const params = orderItemCall![1] as any[]
    expect(params[4]).toBe('Gadget - Medium')
  })

  it('uses fractional qty for non-unit buyMode', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(
      makeBuyNowInput({
        item: {
          productId: 'prod-1',
          variantId: null,
          subVariantId: null,
          qty: 2.5,
          buyMode: 'kg',
          buyUnit: 'kg',
          price: 100,
        },
      })
    )

    const orderItemCall = client.query.mock.calls.find((c: any[]) =>
      (c[0] as string).includes('INSERT INTO order_items')
    )
    const params = orderItemCall![1] as any[]
    // quantity is at index 7
    expect(params[7]).toBe(2.5)
  })

  it('rounds qty to integer for unit buyMode', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))

    await commitOrder(
      makeBuyNowInput({
        item: {
          productId: 'prod-1',
          variantId: null,
          subVariantId: null,
          qty: 2.9,
          buyMode: 'unit',
          buyUnit: null,
          price: 100,
        },
      })
    )

    const orderItemCall = client.query.mock.calls.find((c: any[]) =>
      (c[0] as string).includes('INSERT INTO order_items')
    )
    const params = orderItemCall![1] as any[]
    expect(params[7]).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// commitOrder — store currency
// ---------------------------------------------------------------------------

describe('commitOrder — store currency', () => {
  const JAPAN = { country: 'JP', currency: 'JPY', timeZone: 'Asia/Tokyo', taxRegime: 'none', fyStartMonth: 4, isIndia: false }

  beforeEach(() => {
    vi.resetAllMocks()
    mockQueryMany.mockResolvedValue([])
  })
  afterEach(() => {
    region.current = null
  })

  function makeInput(overrides: Record<string, any> = {}) {
    return {
      mode: 'cart' as const,
      userId: 'user-1',
      user: { email: 't@x.com', phone: null, first_name: 'T', last_name: null },
      addressId: 'addr-1',
      notes: null,
      couponId: null,
      shippingAmount: 0,
      codFeeAmount: 0,
      paymentRecord: { gatewayOrderId: 'g1', paymentId: 'p1', signature: 's1', amountPaise: 106000 },
      cartItems: [makeCartLine()],
      subtotal: 1234,
      taxAmount: 0,
      appliedDiscount: 123.4,
      businessDiscountAmount: 50.6,
      ...overrides,
    }
  }

  function makeClient(address = makeAddress()) {
    return {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [address] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 'ord-1', order_number: 'ORD-1', total_amount: '1060', status: 'confirmed' }] })
        .mockResolvedValue({ rows: [], rowCount: 0 }),
    }
  }

  const callOf = (client: any, frag: string) => client.query.mock.calls.find((c: any[]) => String(c[0]).includes(frag))

  it('an Indian order and its payment carry INR', async () => {
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    await commitOrder(makeInput({ appliedDiscount: 20, businessDiscountAmount: 0 }))
    const order = callOf(client, 'INSERT INTO orders')
    expect(order[0]).toContain('granted_at, currency')
    expect(order[1][8]).toBe(20)
    expect(order[1][27]).toBe('INR')
    expect(callOf(client, 'INSERT INTO payments')[1].at(-1)).toBe('INR')
  })

  it('a JPY order has whole-yen discounts and is stamped JPY', async () => {
    region.current = JAPAN
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    await commitOrder(makeInput())
    const order = callOf(client, 'INSERT INTO orders')
    expect(order[1][8]).toBe(123)
    expect(order[1][9]).toBe(51)
    expect(order[1][12]).toBe(1060)
    expect(order[1][27]).toBe('JPY')
    expect(callOf(client, 'INSERT INTO payments')[1].at(-1)).toBe('JPY')
  })

  it("puts a business buyer's tax ID on an order abroad, and leaves an Indian and a private buyer's alone", async () => {
    const taxIdStep = async (store: Record<string, unknown> | null, user_type: string) => {
      region.current = store
      const client = makeClient()
      mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
      await commitOrder(makeInput({ user: { email: 't@x.com', phone: null, first_name: 'T', last_name: null, user_type } }))
      return callOf(client, 'SET buyer_gstin')
    }
    const germany = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const step = await taxIdStep(germany, 'business')
    expect(step[0]).toContain('FROM business_profiles')
    expect(step[1]).toEqual(['ord-1'])
    expect(await taxIdStep(germany, 'customer')).toBeUndefined()
    expect(await taxIdStep(null, 'business')).toBeUndefined()
  })

  it("snapshots the address's country code", async () => {
    const client = makeClient(makeAddress({ country: 'Japan', country_code: 'JP' }))
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    await commitOrder(makeInput())
    const snapshot = JSON.parse(callOf(client, 'INSERT INTO orders')[1][22])
    expect(snapshot).toMatchObject({ country: 'Japan', country_code: 'JP' })
  })

  it("stores France's date for a French address in a German store, and an Indian order's date as before", async () => {
    // One clock for the order and the dates it is checked against.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T09:00:00Z'))
    try {
      const zones = [
        { id: 'de', name: 'Germany', countries: ['DE'], sort_order: 0, base_rate: '4.90', transit_days_min: 1, transit_days_max: 2 },
        { id: 'fr', name: 'France', countries: ['FR'], sort_order: 1, base_rate: '9.90', transit_days_min: 6, transit_days_max: 8 },
      ]
      mockQueryMany.mockImplementation((async (sql: string) => (String(sql).includes('FROM shipping_zones') ? zones : [])) as any)
      const dateFor = async (pin: string, country?: string) =>
        resolveCheckoutEdd({ pin, store: await getBusinessValues(), handlingDays: 0, extraDays: 0, country })

      region.current = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
      let client = makeClient(makeAddress({ city: 'Paris', state: '', postal_code: '75001', country: 'France', country_code: 'FR' }))
      mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
      await commitOrder(makeInput())
      const france = await dateFor('75001', 'FR')
      expect(callOf(client, 'INSERT INTO orders')[1][24]).toBe(france)
      expect(france).not.toBe(await dateFor('75001', 'DE'))

      region.current = null
      client = makeClient()
      mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
      await commitOrder(makeInput())
      expect(callOf(client, 'INSERT INTO orders')[1][24]).toBe(await dateFor('492001'))
    } finally {
      vi.useRealTimers()
    }
  })
})
