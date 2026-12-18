import { SignJWT, jwtVerify } from 'jose'

const SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET ??
    (() => {
      throw new Error('JWT_SECRET not set')
    })()
)

const DRAFT_TTL_SECONDS = 1800

export interface DraftCartItem {
  productId: string
  variantId: string | null
  subVariantId: string | null
  quantity: number
  buyMode: string
  buyUnit: string | null
  priceAtAddition: number
  /** Picked services / warranty, sorted. */
  addonIds?: string[]
}

export interface DraftBuyNowItem {
  productId: string
  variantId: string | null
  subVariantId: string | null
  qty: number
  buyMode: string
  buyUnit: string | null
  price: number
  /** Hint only — commitOrder re-reads products.is_digital inside its transaction. */
  isDigital?: boolean
  /** Picked services / warranty; re-priced at every step. */
  addonIds?: string[]
}

/** Same-day chosen at checkout, carried to the commit after payment. */
export interface DraftDelivery {
  speed: 'same_day' | 'next_day'
  promiseAt: string
  warehouseId: string | null
}

export interface DraftPayload {
  userId: string
  mode: 'cart' | 'buyNow'
  addressId: string
  couponId: string | null
  shippingAmount: number
  codFeeAmount: number
  cartHash: string | null
  cartItemIds: string[] | null
  buyNowItem: DraftBuyNowItem | null
  notes: string | null
  paymentMethod: 'razorpay'
  businessDiscountAmount: number
  delivery?: DraftDelivery | null
}

export async function signDraftToken(payload: DraftPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${DRAFT_TTL_SECONDS}s`)
    .sign(SECRET)
}

/** `ignoreExpiry`: a draft stored with a payment attempt, read after its 30-minute life (signature still checked). */
export async function verifyDraftToken(token: string, opts: { ignoreExpiry?: boolean } = {}): Promise<DraftPayload | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET, opts.ignoreExpiry ? { clockTolerance: 365 * 24 * 3600 } : undefined)
    if (
      typeof payload.userId !== 'string' ||
      (payload.mode !== 'cart' && payload.mode !== 'buyNow') ||
      typeof payload.addressId !== 'string'
    ) {
      return null
    }
    return {
      userId: payload.userId,
      mode: payload.mode,
      addressId: payload.addressId,
      couponId: (payload.couponId as string) || null,
      shippingAmount: typeof payload.shippingAmount === 'number' ? payload.shippingAmount : 0,
      codFeeAmount: typeof payload.codFeeAmount === 'number' ? payload.codFeeAmount : 0,
      cartHash: (payload.cartHash as string) || null,
      cartItemIds: (payload.cartItemIds as string[]) || null,
      buyNowItem: (payload.buyNowItem as DraftBuyNowItem) || null,
      notes: (payload.notes as string) || null,
      paymentMethod: 'razorpay',
      businessDiscountAmount: typeof payload.businessDiscountAmount === 'number' ? payload.businessDiscountAmount : 0,
      delivery: draftDelivery(payload.delivery),
    }
  } catch {
    return null
  }
}

function draftDelivery(v: unknown): DraftDelivery | null {
  const d = v as Partial<DraftDelivery> | null | undefined
  if (!d || (d.speed !== 'same_day' && d.speed !== 'next_day') || typeof d.promiseAt !== 'string' || Number.isNaN(Date.parse(d.promiseAt))) return null
  return { speed: d.speed, promiseAt: d.promiseAt, warehouseId: typeof d.warehouseId === 'string' ? d.warehouseId : null }
}

export function hashCartItems(items: DraftCartItem[]): string {
  const sorted = [...items].sort((a, b) => {
    const ka = `${a.productId}|${a.variantId || ''}|${a.subVariantId || ''}|${a.buyMode}`
    const kb = `${b.productId}|${b.variantId || ''}|${b.subVariantId || ''}|${b.buyMode}`
    return ka.localeCompare(kb)
  })
  const fp = sorted
    .map(
      i =>
        `${i.productId}:${i.variantId || ''}:${i.subVariantId || ''}:${i.buyMode}:${i.quantity}:${i.priceAtAddition}` +
        (i.addonIds?.length ? `:${i.addonIds.join(',')}` : '')
    )
    .join('|')
  let h = 5381
  for (let i = 0; i < fp.length; i++) {
    h = ((h << 5) + h) ^ fp.charCodeAt(i)
  }
  return (h >>> 0).toString(36)
}
