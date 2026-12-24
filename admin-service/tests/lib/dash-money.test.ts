import { describe, it, expect } from 'vitest'
import { createFormatters } from '@jeffi/i18n'
import { rs, rsCompact, numStr } from '@/components/admin/kit'
import { dashMoney } from '@admin/app/(admin)/admin/dashboard/_components/dash-money'

describe('dashboard amounts', () => {
  it('hands an Indian store the kit\'s own helpers, so its dashboard reads as before', () => {
    const m = dashMoney(true, createFormatters('en', { currency: 'INR', timeZone: 'Asia/Kolkata' }), 'INR')
    expect(m.rs).toBe(rs)
    expect(m.rsCompact).toBe(rsCompact)
    expect(m.numStr).toBe(numStr)
    expect(m.rs(836)).toBe('Rs 836')
    expect(m.rsCompact(213651)).toBe('Rs 2.14 L')
  })

  it('writes a German store\'s amounts in euros, whole, with Western grouping', () => {
    const m = dashMoney(false, createFormatters('en', { currency: 'EUR', timeZone: 'Europe/Berlin' }), 'EUR')
    expect(m.rs(836.4)).toBe('€836')
    expect(m.rs(-1250)).toBe('-€1,250')
    expect(m.rsCompact(9876)).toBe('€9,876')
    expect(m.rsCompact(213651)).toBe('€213.7K')
    expect(m.numStr(213651)).toBe('213,651')
    for (const out of [m.rs(213651), m.rsCompact(25e6), m.numStr(1e6)]) expect(out).not.toMatch(/Rs|₹|\bL\b|Cr|,\d\d,/)
  })
})
