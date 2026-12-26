import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { INDIA_REGION, parseStoreRegion, REGION_KEYS, type StoreRegion } from '@jeffi/i18n'
import { isEuropeanStore } from '../lib/europe'

// The store's country, currency, time zone and tax regime (the `region` of GET /api/store-config). Saved, so the next
// launch prices and dates things the store's way before the config answers. India until a store says otherwise, and
// for a backend that sends no region.

const KEY = 'store-region'

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null)

/** A `region` as the API sends it, read field by field; null for anything that is not one. */
export function regionFrom(raw: unknown): StoreRegion | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.country !== 'string') return null
  return parseStoreRegion({
    [REGION_KEYS.country]: r.country,
    [REGION_KEYS.currency]: text(r.currency),
    [REGION_KEYS.timeZone]: text(r.timeZone),
    [REGION_KEYS.taxRegime]: text(r.taxRegime),
    [REGION_KEYS.fyStartMonth]: text(r.fyStartMonth),
    [REGION_KEYS.pricesIncludeTax]: typeof r.pricesIncludeTax === 'boolean' ? String(r.pricesIncludeTax) : null,
  })
}

const same = (a: StoreRegion, b: StoreRegion) =>
  a.country === b.country && a.currency === b.currency && a.timeZone === b.timeZone && a.taxRegime === b.taxRegime && a.fyStartMonth === b.fyStartMonth && a.pricesIncludeTax === b.pricesIncludeTax

interface RegionState {
  region: StoreRegion
  /** The store config answered: its region wins over a saved one still being read. */
  answered: boolean
  set: (raw: unknown) => void
  hydrate: () => Promise<void>
}

export const useRegionStore = create<RegionState>((set, get) => ({
  region: INDIA_REGION,
  answered: false,
  set: raw => {
    const region = regionFrom(raw) ?? INDIA_REGION
    if (same(region, get().region)) return set({ answered: true })
    set({ region, answered: true })
    AsyncStorage.setItem(KEY, JSON.stringify(region)).catch(() => {})
  },
  hydrate: async () => {
    try {
      const saved = regionFrom(JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null'))
      if (saved && !get().answered) set({ region: saved })
    } catch {
      // keep India until the store answers
    }
  },
}))

/** For code outside React (formatters, lib). */
export const currentRegion = (): StoreRegion => useRegionStore.getState().region

export const useStoreRegion = (): StoreRegion => useRegionStore(s => s.region)

export const useStoreIsIndia = (): boolean => useRegionStore(s => s.region.isIndia)

export const useIsEuropeanStore = (): boolean => useRegionStore(s => isEuropeanStore(s.region.country))
