import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import { count, money, when } from '@/components/admin/kit'
import { useStoreFormats } from '@admin/app/(admin)/admin/_insights/store-formats'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const AT = '2026-03-01T10:00:00Z'

describe('useStoreFormats', () => {
  beforeEach(() => {
    region = undefined
  })

  it("gives an Indian store the kit's own helpers and India's clock", () => {
    const { result } = renderHook(() => useStoreFormats())
    expect(result.current.india).toBe(true)
    expect(result.current.money).toBe(money)
    expect(result.current.count).toBe(count)
    expect(result.current.when(AT)).toBe(when(AT))
    expect(result.current.when(null)).toBe('-')
  })

  it("gives a German store euros and Berlin's clock", () => {
    region = GERMANY
    const { result } = renderHook(() => useStoreFormats())
    expect(result.current.india).toBe(false)
    expect(result.current.money(1234)).toMatch(/€/)
    expect(result.current.money(1234)).not.toMatch(/₹/)
    expect(result.current.when(AT)).toBe(when(AT, 'Europe/Berlin'))
    expect(result.current.when(AT)).not.toBe(when(AT))
  })
})
