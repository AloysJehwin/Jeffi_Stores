import { addressCountry } from '@/lib/site/address-lines'

// Module-level promise cache — one fetch per unique key per page load.
// Keyed by "pin|handlingDays|extraDays" (and the country abroad) so cards with the same params share a single request.
const eddCache = new Map<string, Promise<string | null>>()
const addressCache = new Map<string, Promise<DefaultAddress>>()

type DefaultAddress = { pin: string | null; country: string | null }

function fetchEdd(pin: string | null, handlingDays: number, extraDays: number, country?: string | null): Promise<string | null> {
  const key = `${pin ?? ''}|${handlingDays}|${extraDays}${country ? `|${country}` : ''}`
  if (!eddCache.has(key)) {
    const params = new URLSearchParams()
    if (pin) params.set('pin', pin)
    // Abroad the zone that dates an address is found by its country.
    if (country) params.set('country', country)
    params.set('handlingDays', String(handlingDays))
    if (extraDays > 0) params.set('extraDays', String(extraDays))
    const url = `/api/products/edd?${params.toString()}`
    eddCache.set(
      key,
      fetch(url)
        .then(r => (r.ok ? r.json() : null))
        .then(d => d?.edd ?? null)
        .catch(() => null)
    )
  }
  return eddCache.get(key)!
}

function fetchDefaultAddress(portal?: 'business'): Promise<DefaultAddress> {
  const key = portal ?? 'visitor'
  if (!addressCache.has(key)) {
    const headers: Record<string, string> = portal === 'business' ? { 'X-Auth-Portal': 'business' } : {}
    addressCache.set(
      key,
      fetch('/api/user/addresses', { headers })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          const list = d?.addresses ?? []
          const address = list.find((a: any) => a.is_default) ?? list[0]
          return {
            pin: list.find((a: any) => a.is_default)?.postal_code ?? list[0]?.postal_code ?? null,
            country: address ? addressCountry(address) : null,
          }
        })
        .catch(() => ({ pin: null, country: null }))
    )
  }
  return addressCache.get(key)!
}

/** abroad: a store outside India, whose shipping zones date the default address by its country. */
export async function resolveEdd(
  loggedIn: boolean,
  handlingDays: number,
  extraDays: number,
  portal?: 'business',
  abroad = false
): Promise<string | null> {
  if (!loggedIn) return fetchEdd(null, handlingDays, extraDays)
  const address = await fetchDefaultAddress(portal)
  return fetchEdd(address.pin, handlingDays, extraDays, abroad ? address.country : null)
}

// Call on logout / address change so next render refetches.
export function invalidateEddCache() {
  eddCache.clear()
  addressCache.clear()
}
