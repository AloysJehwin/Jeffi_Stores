import type { MarketplaceKit } from '../registry'
import { ebayAdapter, type EbayAdapter } from './adapter'
import { withVerificationToken } from './connect'

// eBay in the marketplace registry: what the connect form asks for, and the adapter tied to the store's
// region (currency, country) and its SKU table. Settings beyond keys (policies, price rules) have their own form.

export const EBAY_FIELDS: MarketplaceKit['fields'] = [
  { key: 'client_id', label: 'App ID (Client ID)', placeholder: 'eBay developer account › Application keys' },
  { key: 'client_secret', label: 'Cert ID (Client Secret)', secret: true },
  { key: 'ru_name', label: 'RuName (eBay Redirect URL name)', placeholder: 'User Tokens › Get a Token from eBay via Your Application' },
  { key: 'sites', label: 'eBay sites', placeholder: 'EBAY_US,EBAY_GB,EBAY_DE' },
  { key: 'location_key', label: 'Ship-from location name', optional: true, placeholder: 'Created on eBay when you first list; letters and digits' },
]

export function ebayKitAdapter(creds: Parameters<MarketplaceKit['adapter']>[0]): EbayAdapter {
  const a = ebayAdapter(creds, {
    standing: async () => {
      const { getStoreRegion } = await import('@/lib/region/store-region-server')
      const region = await getStoreRegion()
      // An Indian store's export terms are written by the order upsert (GST export), not here.
      return { storeCurrency: region.currency, storeCountry: region.country, timeZone: region.timeZone }
    },
    skuRows: async ourSkus => {
      const { skuRows } = await import('./store')
      const want = new Set(ourSkus)
      return (await skuRows()).filter(r => want.has(r.ourSku))
    },
    stopped: async ourSkus => (await import('./store')).stoppedSkus(ourSkus),
    returnsPolled: async (site, failure) => (await import('./store')).noteReturnsPoll(site, failure),
    ourSkus: async ebaySkus => (await import('./store')).ourSkusFor(ebaySkus),
    sent: async rows => (await import('./store')).recordSent(rows),
    storedRate: async (orderId, currency) => (await import('./store')).storedRate(orderId, currency),
  })
  return Object.assign(a, {
    afterSync: async () => {
      const [{ ebayAfterSync }, { getStoreRegion }] = await Promise.all([import('./job'), import('@/lib/region/store-region-server')])
      return ebayAfterSync(a, creds, (await getStoreRegion()).currency)
    },
  })
}

export const ebayKit: MarketplaceKit = {
  fields: EBAY_FIELDS,
  adapter: ebayKitAdapter,
  // The deletion address must answer eBay before live keys work, so its token exists from the first save.
  prepare: withVerificationToken,
  shown: creds => {
    const f = creds?.fields ?? {}
    return Object.fromEntries(
      [['verification_token', f.verification_token], ['signed_in_until', f.refresh_token ? f.refresh_token_expires_at : undefined]].filter((e): e is [string, string] => !!e[1])
    )
  },
}
