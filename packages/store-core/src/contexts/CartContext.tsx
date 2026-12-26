'use client'

import { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { useStoreConfig } from './StoreConfigContext'
import { cartLineTotal } from '@/lib/orders/cart-line-price'
import type { PricedOffer, ResolvedAddon } from '@/lib/catalog/product-addons-shared'
import type { PriorPrice } from '@/lib/catalog/prior-price-shared'

interface CartItem {
  id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  quantity: number
  addon_ids?: string[]
  /** Picked services / warranty, priced by the server for this line. */
  addons?: ResolvedAddon[]
  /** What the line's variant offers. */
  available_addons?: PricedOffer[]
  price_at_addition: number
  /** The line's 30-day prior price (rule 4(13)), GST-inclusive and ex-GST, per base unit; null when none recorded. */
  prior_price?: PriorPrice | null
  /** Its variant / sub-variant's extra delivery days and once-per-line charge (0 = none). */
  option_extra_days?: number
  option_extra_charge?: number
  buy_mode: string
  buy_unit: string | null
  /** What one of the unit bought (buy_mode) holds; null for one piece. GST-off lines are priced with it. */
  unit_factor?: number | string | null
  cart_item_unit?: {
    unit: string
    display_label: string | null
    factor: number
    is_base: boolean
    dimension: string | null
    min_qty?: number | null
    max_qty?: number | null
    qty_step?: number | null
  } | null
  products: {
    id: string
    name: string
    slug: string
    sku: string | null
    base_price: number
    price_ex_gst: number | null
    mrp: number | null
    gst_percentage: number | null
    stock_status: string
    brand_name: string | null
    category_id: string | null
    is_active?: boolean | null
    fragile?: boolean | null
    hazardous?: boolean | null
    flammable?: boolean | null
    product_images: Array<{
      thumbnail_url: string
      image_url: string
      is_primary: boolean
      blurhash?: string | null
    }>
  }
  variant: {
    id: string
    variant_name: string
    sku: string
    price: number | null
    mrp: number | null
    price_ex_gst: number | null
    stock_status: string
    pricing_type?: string
    unit?: string | null
    numeric_value?: number | null
  } | null
  sub_variant: {
    id: string
    sub_variant_name: string
    sku: string | null
    price: number | null
    mrp: number | null
    price_ex_gst: number | null
    mrp_ex_gst: number | null
    stock_status: string
    inventory_quantity: number
  } | null
}

/** What went into the cart. The server takes the pack of a product sold only in packs, and at least its least quantity. */
export interface AddedToCart {
  quantity: number
  unit: { unit: string; display_label: string | null; dimension: string | null } | null
}

interface CartContextType {
  cartItems: CartItem[]
  savedItems: CartItem[]
  cartCount: number
  isLoading: boolean
  addToCart: (
    productId: string,
    quantity?: number,
    variantId?: string,
    buyMode?: string,
    buyUnit?: string,
    subVariantId?: string,
    addonIds?: string[]
  ) => Promise<AddedToCart | void>
  removeFromCart: (cartItemId: string) => Promise<void>
  setLineAddons: (cartItemId: string, addonIds: string[]) => Promise<void>
  /** Services and warranty on the active cart (not in the goods subtotal). */
  getAddonsTotal: () => number
  updateQuantity: (cartItemId: string, quantity: number) => Promise<void>
  saveForLater: (cartItemId: string) => Promise<void>
  moveToCart: (cartItemId: string) => Promise<void>
  refreshCart: () => Promise<void>
  getCartTotal: () => number
  getCartTax: () => number
  clearCart: () => void
}

const CartContext = createContext<CartContextType | undefined>(undefined)

export function CartProvider({ children }: { children: ReactNode }) {
  const [cartItems, setCartItems] = useState<CartItem[]>([])
  const [savedItems, setSavedItems] = useState<CartItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const { user } = useAuth()
  const storeConfig = useStoreConfig()
  const gstEnabled = storeConfig.flags.gstEnabled
  const currency = storeConfig.region?.currency
  const prevUserIdRef = useRef<string | null | undefined>(undefined)

  const portalHeaders = (): Record<string, string> => (user?.isBusiness ? { 'X-Auth-Portal': 'business' } : {})

  const fetchCart = async () => {
    try {
      const headers = portalHeaders()
      const [activeRes, savedRes] = await Promise.all([
        fetch('/api/cart', { credentials: 'include', headers }),
        fetch('/api/cart?saved=1', { credentials: 'include', headers }),
      ])
      if (activeRes.ok) {
        const data = await activeRes.json()
        setCartItems(data.items || [])
      }
      if (savedRes.ok) {
        const data = await savedRes.json()
        setSavedItems(data.items || [])
      }
    } catch {
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchCart()
  }, [])

  useEffect(() => {
    const currentUserId = user?.id ?? null
    if (prevUserIdRef.current === undefined) {
      prevUserIdRef.current = currentUserId
      return
    }
    if (prevUserIdRef.current !== currentUserId) {
      prevUserIdRef.current = currentUserId
      fetchCart()
    }
  }, [user])

  const addToCart = async (
    productId: string,
    quantity = 1,
    variantId?: string,
    buyMode = 'unit',
    buyUnit?: string,
    subVariantId?: string,
    addonIds?: string[]
  ) => {
    try {
      const response = await fetch('/api/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...portalHeaders() },
        body: JSON.stringify({
          productId,
          quantity,
          variantId: variantId || null,
          buyMode,
          buyUnit: buyUnit || null,
          subVariantId: subVariantId || null,
          ...(addonIds?.length ? { addonIds } : {}),
        }),
        credentials: 'include',
      })

      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Failed to add to cart')
      await fetchCart()
      if (data?.added) return { quantity: Number(data.added), unit: data.unit ?? null }
    } catch (error) {
      throw error
    }
  }

  const removeFromCart = async (cartItemId: string) => {
    try {
      const response = await fetch(`/api/cart?id=${cartItemId}`, {
        method: 'DELETE',
        headers: portalHeaders(),
        credentials: 'include',
      })

      if (response.ok) {
        await fetchCart()
      } else {
        throw new Error('Failed to remove from cart')
      }
    } catch (error) {
      throw error
    }
  }

  const updateQuantity = async (cartItemId: string, quantity: number) => {
    setCartItems(prev => prev.map(item => (item.id === cartItemId ? { ...item, quantity } : item)))
    try {
      const response = await fetch('/api/cart', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...portalHeaders() },
        body: JSON.stringify({ cartItemId, quantity }),
        credentials: 'include',
      })

      if (response.ok) {
        fetchCart()
      } else {
        const data = await response.json()
        await fetchCart()
        throw new Error(data.error || 'Failed to update quantity')
      }
    } catch (error) {
      throw error
    }
  }

  const setLineAddons = async (cartItemId: string, addonIds: string[]) => {
    setCartItems(prev => prev.map(item => (item.id === cartItemId ? { ...item, addon_ids: addonIds } : item)))
    const response = await fetch('/api/cart', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...portalHeaders() },
      body: JSON.stringify({ cartItemId, addonIds }),
      credentials: 'include',
    })
    await fetchCart()
    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      throw new Error(data.error || 'Failed to update services')
    }
  }

  const getAddonsTotal = () =>
    Math.round(cartItems.reduce((s, item) => s + (item.addons ?? []).reduce((a, x) => a + Number(x.total || 0), 0), 0) * 100) / 100

  const saveForLater = async (cartItemId: string) => {
    try {
      const response = await fetch('/api/cart', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...portalHeaders() },
        body: JSON.stringify({ cartItemId, savedForLater: true }),
        credentials: 'include',
      })
      if (response.ok) {
        await fetchCart()
      } else {
        const data = await response.json()
        throw new Error(data.error || 'Failed to save for later')
      }
    } catch (error) {
      throw error
    }
  }

  const moveToCart = async (cartItemId: string) => {
    try {
      const response = await fetch('/api/cart', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...portalHeaders() },
        body: JSON.stringify({ cartItemId, savedForLater: false }),
        credentials: 'include',
      })
      if (response.ok) {
        await fetchCart()
      } else {
        const data = await response.json()
        throw new Error(data.error || 'Failed to move to cart')
      }
    } catch (error) {
      throw error
    }
  }

  const refreshCart = async () => {
    await fetchCart()
  }

  const getCartTotal = () => {
    return cartItems.reduce((total, item) => {
      // GST off ⇒ the ex-GST price times the unit's factor, in the store's currency, as the order charges it.
      if (!gstEnabled) return total + cartLineTotal(item, false, currency)
      // GST on ⇒ the inclusive price (frozen add-time price for custom qty).
      const isCustomQty = !!(item.cart_item_unit?.dimension && item.cart_item_unit.dimension !== 'count')
      const unitFactor = !isCustomQty && item.cart_item_unit?.factor ? Number(item.cart_item_unit.factor) : 1
      const price = isCustomQty
        ? item.price_at_addition
        : (item.sub_variant?.price ?? item.variant?.price ?? item.products.base_price) * unitFactor
      return total + price * item.quantity
    }, 0)
  }

  const getCartTax = () => {
    // GST off ⇒ prices are ex-GST ⇒ no tax to display.
    if (!gstEnabled) return 0
    return cartItems.reduce((tax, item) => {
      const isCustomQty = !!(item.cart_item_unit?.dimension && item.cart_item_unit.dimension !== 'count')
      const unitFactor = !isCustomQty && item.cart_item_unit?.factor ? Number(item.cart_item_unit.factor) : 1
      const price = isCustomQty
        ? item.price_at_addition
        : (item.sub_variant?.price ?? item.variant?.price ?? item.products.base_price) * unitFactor
      const gstRate = item.products.gst_percentage || 0
      const itemTotal = price * item.quantity
      const itemTax = itemTotal - itemTotal / (1 + gstRate / 100)
      return tax + itemTax
    }, 0)
  }

  const clearCart = () => {
    setCartItems([])
  }

  const cartCount = cartItems.length

  return (
    <CartContext.Provider
      value={{
        cartItems,
        savedItems,
        cartCount,
        isLoading,
        addToCart,
        removeFromCart,
        setLineAddons,
        getAddonsTotal,
        updateQuantity,
        saveForLater,
        moveToCart,
        refreshCart,
        getCartTotal,
        getCartTax,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const context = useContext(CartContext)
  if (context === undefined) {
    throw new Error('useCart must be used within a CartProvider')
  }
  return context
}

/** The cart, or null outside a CartProvider (the business portal, the onboarding studio's preview). */
export function useCartOptional() {
  return useContext(CartContext) ?? null
}
