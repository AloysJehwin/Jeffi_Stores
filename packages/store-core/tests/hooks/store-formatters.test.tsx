import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { StoreConfigProvider, useStoreConfig, type StoreConfig } from '@/contexts/StoreConfigContext'
import { INDIA_REGION, parseStoreRegion } from '@/lib/region/store-region'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { PLATFORM_CURRENCY, formatPlatformMoney, usePlatformMoney } from '@/hooks/usePlatformMoney'

const US = parseStoreRegion({ store_country: 'US', store_currency: 'USD', store_time_zone: 'America/New_York' })
// 10:30 in New York, 21:00 in India.
const AFTERNOON = '2026-03-05T15:30:00Z'
const text = (s: string) => s.replace(/\s+/g, ' ')

// The provider refreshes from /api/store-config on mount; this is what that answers (404 while null).
let refreshed: unknown = null
beforeEach(() => {
  refreshed = null
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(refreshed), { status: refreshed ? 200 : 404 }))
})

// RootLayout's initial config, cut to what the hooks read.
const inStore = (config?: Partial<StoreConfig>) => ({ children }: { children: ReactNode }) => (
  <StoreConfigProvider initialConfig={config as StoreConfig | undefined}>{children}</StoreConfigProvider>
)

describe('useStoreFormatters', () => {
  it('formats in the store’s currency and time zone', () => {
    const { result } = renderHook(() => useStoreFormatters(), { wrapper: inStore({ region: US }) })
    expect(result.current.money(1234.5)).toBe('$1,234.50')
    expect(text(result.current.time(AFTERNOON))).toBe('10:30 AM')
  })

  it('reads India for an Indian store, before a region is known and outside a provider', () => {
    for (const wrapper of [inStore({ region: INDIA_REGION }), inStore()]) {
      const { result } = renderHook(() => useStoreFormatters(), { wrapper })
      expect(result.current.money(1234.5)).toBe('₹1,234.50')
      expect(text(result.current.time(AFTERNOON))).toBe('9:00 pm')
    }
    expect(renderHook(() => useStoreFormatters()).result.current.money(1)).toBe('₹1.00')
  })

  it('takes up the region the store-config refresh brings', async () => {
    refreshed = { region: US }
    const { result } = renderHook(() => useStoreFormatters(), { wrapper: inStore({ region: INDIA_REGION }) })
    await waitFor(() => expect(result.current.money(10)).toBe('$10.00'))
  })

  it('takes up from the refresh whether delivery is extra, and keeps what the page said when an answer leaves it out', async () => {
    refreshed = { slug: 'halo' }
    const kept = renderHook(() => useStoreConfig(), { wrapper: inStore({ deliveryExtra: true }) })
    await waitFor(() => expect(kept.result.current.slug).toBe('halo'))
    expect(kept.result.current.deliveryExtra).toBe(true)
    refreshed = { deliveryExtra: false }
    const free = renderHook(() => useStoreConfig().deliveryExtra, { wrapper: inStore({ deliveryExtra: true }) })
    await waitFor(() => expect(free.result.current).toBe(false))
  })

  it('ignores a refresh without a usable region', async () => {
    refreshed = { slug: 'halo', region: { currency: 5 } }
    const { result } = renderHook(() => ({ slug: useStoreConfig().slug, format: useStoreFormatters() }), { wrapper: inStore({ region: US }) })
    await waitFor(() => expect(result.current.slug).toBe('halo'))
    expect(result.current.format.money(10)).toBe('$10.00')
  })

  it('keeps the same formatters across renders', () => {
    const { result, rerender } = renderHook(() => useStoreFormatters(), { wrapper: inStore({ region: US }) })
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
  })
})

describe('platform money', () => {
  it('stays in rupees whatever the store’s region', () => {
    const { result } = renderHook(() => ({ store: useStoreFormatters(), platform: usePlatformMoney() }), { wrapper: inStore({ region: US }) })
    expect(result.current.store.money(499)).toBe('$499.00')
    expect(result.current.platform(499)).toBe('₹499.00')
    expect(result.current.platform(1234.5, { fractionDigits: 0 })).toBe('₹1,235')
  })

  it('formats on the server too, in Indian grouping in every language', () => {
    expect(PLATFORM_CURRENCY).toBe('INR')
    expect(formatPlatformMoney(99999.99)).toBe('₹99,999.99')
    expect(formatPlatformMoney(123456, { locale: 'ta' })).toBe('₹1,23,456.00')
    expect(formatPlatformMoney(1234.56, { fractionDigits: 0 })).toBe('₹1,235')
  })
})
