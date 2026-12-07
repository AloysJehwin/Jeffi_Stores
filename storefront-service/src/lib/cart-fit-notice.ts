import { getTranslations } from 'next-intl/server'
import type { CartFit } from '@/lib/orders/cart-limit'

/** The shopper's message when a bulk refill left products out under the cart limit: how many fit, and which were left out. */
export async function cartFitNotice(fit?: CartFit | null): Promise<string | null> {
  if (!fit || !fit.max || fit.skip.size === 0) return null
  const t = await getTranslations('checkout')
  return t('errors.cart.fitLimit', { max: fit.max, fit: fit.fit, total: fit.total, left: fit.names.join(', ') })
}
