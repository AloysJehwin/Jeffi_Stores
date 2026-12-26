import { getTranslations } from 'next-intl/server'
import { OPTION_MISSING } from '@/lib/orders/cart-options'

// store-core's cart and stock checks answer in English (other apps share them), so shopper routes translate by pattern.
// An unknown message is passed through. i18n-keys: checkout.errors.cart.*
type Translate = (key: string, values?: Record<string, string | number>) => string

const RULES: [RegExp, string, string[]?][] = [
  [/^Quantity must be greater than zero\.$/, 'qtyZero'],
  [/^Quantity must be a whole number\.$/, 'qtyWhole'],
  [/^Minimum quantity is (\S+) (.+)\.$/, 'minQty', ['min', 'unit']],
  [/^Maximum quantity is (\S+) (.+)\.$/, 'maxQty', ['max', 'unit']],
  [/^Quantity must be in multiples of (\S+) (.+)\.$/, 'qtyStep', ['step', 'unit']],
  [/^Max quantity already in cart \(max (\S+)\)$/, 'maxInCart', ['max']],
  [/^You can add up to (\S+) more — (\S+) already in your cart \(max (\S+)\)$/, 'canAdd', ['left', 'inCart', 'max']],
  [/^Minimum order for business buyers is (\S+) pieces \((\S+) packs\)\.$/, 'moqPacks', ['min', 'units']],
  [/^Minimum order for business buyers is (\S+) pieces\.$/, 'moq', ['min']],
  [/^(.+) has just sold out\. Remove it to continue\.$/, 'soldOut', ['item']],
  [/^Product not found or inactive$/, 'notFoundOrInactive'],
  [/^Digital products sell as 1 pc$/, 'digitalOnePiece'],
  [/^Variant not found$/, 'variantNotFound'],
  [/^Sub-variant not found$/, 'subVariantNotFound'],
  [/^This item is currently out of stock$/, 'outOfStock'],
  [/^Your cart can hold at most (\d+) different items\. Remove some to continue\.$/, 'overProductLimit', ['max']],
  [/^Could not resolve price for this product$/, 'noPrice'],
]

const STOCK_LEFT = /^Only (\d+(?: .+?)?) of (.+) (?:is|are) left\. Lower the quantity to continue\.$/

/** What a shopper is told who named no option: the words on the cards' buttons. */
export const chooseOptions = async (): Promise<string> => (await getTranslations('storefront'))('product.actions.chooseOptions')

/** Why buy-now is refused. */
export const buyNowRefusal = async (message: string, t: Translate): Promise<string> =>
  message === OPTION_MISSING ? chooseOptions() : shopperMessage(message, t)

export function shopperMessage(message: string, t: Translate): string {
  // A business MOQ message carries the product name in front.
  const named = /^(.+?): (Minimum order for business buyers .+)$/.exec(message)
  if (named) return `${named[1]}: ${shopperMessage(named[2], t)}`

  const stock = STOCK_LEFT.exec(message)
  if (stock) return t('errors.cart.stockLeft', { count: parseInt(stock[1], 10), quantity: stock[1], item: stock[2] })

  for (const [pattern, key, names = []] of RULES) {
    const found = pattern.exec(message)
    if (found) return t(`errors.cart.${key}`, Object.fromEntries(names.map((name, i) => [name, found[i + 1]])))
  }
  return message
}
