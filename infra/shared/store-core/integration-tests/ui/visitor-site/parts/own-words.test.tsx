import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import checkout from '../../../../../i18n/messages/en/checkout.json'
import storefront from '../../../../../i18n/messages/en/storefront.json'

vi.mock('@/components/visitor/site/code/parts/cart/context', () => ({ useCartParts: () => ({ isLoading: false, cartItems: [{ id: 'l1' }] }) }))
vi.mock('@/components/visitor/site/code/parts/cart/pieces', () => ({
  CartMobileBar: () => null,
  CheckoutCta: ({ label }: { label?: string }) => <button>{label ?? 'reader'}</button>,
}))
vi.mock('@/components/visitor/pdp/ProductPageProvider', () => ({ useProductPage: () => ({ purchase: { digital: false } }) }))
vi.mock('@/components/visitor/ProductDetailClient', () => ({}))
vi.mock('@/components/visitor/ProductActions', () => ({
  BuyNowButton: ({ label }: { label?: string }) => <button>{label ?? 'reader'}</button>,
  PurchaseButtons: ({ addLabel }: { addLabel?: string }) => <button>{addLabel ?? 'reader'}</button>,
  PurchaseAddons: () => null,
  PurchaseNotices: () => null,
  PurchaseStickyBar: () => null,
  PurchaseSubscribe: () => null,
}))

import { CheckoutButtonPart } from '@/components/visitor/site/code/parts/cart/parts'
import { AddToCartPart, BuyNowPart } from '@/components/visitor/site/code/parts/product/pieces'

afterEach(cleanup)

const says = (el: React.ReactElement) => {
  render(el)
  const words = screen.getByRole('button').textContent
  cleanup()
  return words
}

describe("a design's words for a button", () => {
  it("leave the button to the reader's language when they are its own English default", () => {
    expect(says(<CheckoutButtonPart label={checkout.parts.proceed} />)).toBe('reader')
    expect(says(<AddToCartPart label={storefront.product.actions.addToCart} />)).toBe('reader')
    expect(says(<BuyNowPart label={storefront.product.actions.buyNow} />)).toBe('reader')
    expect(says(<CheckoutButtonPart />)).toBe('reader')
  })

  it('stay as written when they are its own', () => {
    expect(says(<CheckoutButtonPart label="Checkout securely" />)).toBe('Checkout securely')
    expect(says(<CheckoutButtonPart label="Checkout" />)).toBe('Checkout')
    expect(says(<AddToCartPart label="Add to bag" />)).toBe('Add to bag')
    expect(says(<BuyNowPart label="Buy now" />)).toBe('Buy now')
  })
})
