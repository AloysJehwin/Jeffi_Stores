import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'

const nav = vi.hoisted(() => ({ search: '', replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => '/admin/financial',
  useSearchParams: () => new URLSearchParams(nav.search),
}))
const cfg = vi.hoisted(() => ({ region: undefined as unknown }))
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region: cfg.region }) }
})

import { parsePresetFromUrl, useFinancePeriod } from '@admin/app/(admin)/admin/financial/_components/finance-period'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

describe('useFinancePeriod', () => {
  // Christmas Eve in Berlin, already the 25th in India.
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-24T20:00:00Z'), toFake: ['Date'] })
    nav.search = ''
    nav.replace.mockClear()
    cfg.region = undefined
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("opens on the store's own financial year and day, and picks presets by them", () => {
    cfg.region = GERMANY
    const { result } = renderHook(() => useFinancePeriod('fy'))
    expect(result.current).toMatchObject({ preset: 'fy', from: '2026-01-01', to: '2026-12-24' })
    act(() => result.current.setPreset('month'))
    expect(nav.replace).toHaveBeenCalledWith('/admin/financial?from=2026-12-01&to=2026-12-24', { scroll: false })
  })

  it("keeps India's April and day", () => {
    for (const region of [INDIA_REGION, undefined]) {
      cfg.region = region
      const { result } = renderHook(() => useFinancePeriod('fy'))
      expect(result.current).toMatchObject({ preset: 'fy', from: '2026-04-01', to: '2026-12-25' })
      act(() => result.current.setPreset('month'))
      expect(nav.replace).toHaveBeenLastCalledWith('/admin/financial?from=2026-12-01&to=2026-12-25', { scroll: false })
    }
  })

  it("names a link's range by the year of the store that opens it", () => {
    const link = new URLSearchParams('from=2026-01-01&to=2026-12-24')
    expect(parsePresetFromUrl(link, '30d', { today: '2026-12-24', fyStartMonth: GERMANY.fyStartMonth })).toBe('fy')
    expect(parsePresetFromUrl(link)).toBe('custom')
  })
})
