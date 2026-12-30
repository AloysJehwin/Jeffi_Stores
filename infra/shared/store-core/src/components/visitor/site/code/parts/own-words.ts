// The English defaults of the buttons a design may word itself (checkout.parts.proceed, storefront.product.actions).
const STANDARD = { checkout: 'Proceed to Checkout', addToCart: 'Add to Cart', buyNow: 'Buy Now' }

/** A design's words for a button. The part's own English default, written out, counts as none: the button then speaks the reader's language. */
export const ownWords = (button: keyof typeof STANDARD, label?: string) => (label && label !== STANDARD[button] ? label : undefined)
