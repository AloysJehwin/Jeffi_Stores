import { api } from '../api/client'
import { currentRegion } from '../stores/regionStore'
import { addressCountry } from './addressLines'

// One request per unique key, shared by every card (mirrors the web's edd-cache).
const eddCache = new Map<string, Promise<string | null>>()
// Settled answers, so a card mounting mid-scroll renders its date at once instead of re-rendering for it.
const eddValues = new Map<string, string | null>()
// The default address's postcode, and its country for a store abroad.
type DefaultAddress = { pin: string | null; country: string | null }
let addressPromise: Promise<DefaultAddress> | null = null
let addressValue: DefaultAddress | undefined

// The country (abroad only) keys its own answers.
const eddKey = (pin: string | null, handlingDays: number, extraDays: number, country?: string | null) =>
  `${pin ?? ''}|${handlingDays}|${extraDays}${country ? `|${country}` : ''}`

function fetchEdd(pin: string | null, handlingDays: number, extraDays: number, country?: string | null): Promise<string | null> {
  const key = eddKey(pin, handlingDays, extraDays, country)
  if (!eddCache.has(key)) {
    const params = new URLSearchParams()
    if (pin) params.set('pin', pin)
    // Abroad the zone that dates an address is found by its country.
    if (country) params.set('country', country)
    params.set('handlingDays', String(handlingDays))
    if (extraDays > 0) params.set('extraDays', String(extraDays))
    const p = api<{ edd?: string }>(`/api/products/edd?${params.toString()}`)
      .then(d => d?.edd ?? null)
      .catch(() => null)
    eddCache.set(key, p)
    p.then(v => {
      if (eddCache.get(key) === p) eddValues.set(key, v)
    })
  }
  return eddCache.get(key)!
}

type SavedAddress = { is_default?: boolean; postal_code?: string; country?: string | null; country_code?: string | null }

function defaultAddress(): Promise<DefaultAddress> {
  if (!addressPromise) {
    const p = api<{ addresses?: SavedAddress[] }>('/api/user/addresses')
      .then(d => {
        const list = d?.addresses ?? []
        const address = list.find(a => a.is_default) ?? list[0]
        const region = currentRegion()
        return {
          pin: list.find(a => a.is_default)?.postal_code ?? list[0]?.postal_code ?? null,
          country: address && !region.isIndia ? addressCountry(address, region.country) : null,
        }
      })
      .catch(() => ({ pin: null, country: null }))
    addressPromise = p
    p.then(v => {
      if (addressPromise === p) addressValue = v
    })
  }
  return addressPromise
}

export async function resolveEdd(loggedIn: boolean, handlingDays: number, extraDays: number): Promise<string | null> {
  if (!loggedIn) return fetchEdd(null, handlingDays, extraDays)
  const address = await defaultAddress()
  return fetchEdd(address.pin, handlingDays, extraDays, address.country)
}

/** The answer resolveEdd would give, if it has already settled; undefined while unknown. */
export function peekEdd(loggedIn: boolean, handlingDays: number, extraDays: number): string | null | undefined {
  const address = loggedIn ? addressValue : { pin: null, country: null }
  if (address === undefined) return undefined
  return eddValues.get(eddKey(address.pin, handlingDays, extraDays, address.country))
}

/** Call on sign-in/out or an address change. */
export function invalidateEddCache() {
  eddCache.clear()
  eddValues.clear()
  addressPromise = null
  addressValue = undefined
}
