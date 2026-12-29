import 'server-only'
import { keepDays } from './days'
import { sendEvening } from './mail'
import { lookForOwnProducts } from './products'
import { readSettings } from './settings'
import { loadStores } from './stores'

/** Hourly (CRON_JOBS new_stores): which live stores have a product of their own, the day's row, and the evening mail. */
export async function runNewStores(now = new Date()) {
  const products = await lookForOwnProducts()
  const [settings, stores] = await Promise.all([readSettings(), loadStores()])
  const kept = await keepDays(stores, settings, now)
  const mail = await sendEvening(settings, now)
  return { products, kept, mail }
}
