import type { LiveRoute } from './routes'

// The controller's pages and the tables they show. A page left out refreshes for any table but the chatty ones.
export const CONTROLLER_LIVE_ROUTES: LiveRoute[] = [
  { path: /^\/orders(\/|$)/, tables: /^(orders?|order_|payment|refund|return|replacement|shipment|invoice)/ },
  // Workflow pages load and poll their own data (and draw canvases): a refresh would only redraw their header.
  { path: /^\/workflows(\/|$)/, tables: null },
]
