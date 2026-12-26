import type { LiveRoute } from './routes'

// The store admin's pages and the tables they show. A page left out refreshes for any table but the chatty ones.
export const ADMIN_LIVE_ROUTES: LiveRoute[] = [
  { path: /^\/orders(\/|$)/, tables: /^(orders?|order_|payment|refund|return|replacement|shipment|invoice|cod_|pack|pick|delhivery|marketplace_order)/ },
  { path: /^\/inventory(\/|$)/, tables: /^(inventory|stock|product|variant|warehouse|purchase_order|goods_receipt)/ },
  { path: /^\/products(\/|$)/, tables: /^(product|variant|categor|brand|inventory|stock|price|offer|channel_products)/ },
  { path: /^\/customers(\/|$)/, tables: /^(users|addresses|customer|orders?|order_|task|wallet|loyalty|review|support|message)/ },
  { path: /^\/tasks(\/|$)/, tables: /^task/ },
]
