import 'server-only'
import { askedPrice } from '@/lib/catalog/asked-price'
import { fromPriceWords } from '@/lib/i18n/from-price'
import { amountText } from '@/lib/replies/money'
import type { CatalogMatch } from '../inbox-types'
import { inr } from './common'

/** What the shop asks for a product, for a message to the customer: "₹236 / box", "From ₹100" in the chat's language. */
export async function askedText(m: CatalogMatch, lang?: string | null): Promise<string> {
  const asked = m.asked ?? { price: m.price }
  const [money, from] = await Promise.all([amountText(inr), asked.varies ? fromPriceWords(lang) : undefined])
  return askedPrice(asked, money, from)
}
