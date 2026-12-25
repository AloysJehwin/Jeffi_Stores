import { describe, it, expect } from 'vitest'
import { createFormatters } from '@jeffi/i18n'
import { count, money, when } from '@/components/admin/kit'
import { formatKpi } from '@/lib/overviews/ops-kpi'
import { storeKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

describe('overview figures', () => {
  it('hands an Indian store the shared helpers, so its overviews read as before', () => {
    const k = storeKpiFormats(true, createFormatters('en', { currency: 'INR', timeZone: 'Asia/Kolkata' }))
    expect(k.formatKpi).toBe(formatKpi)
    expect(k.money).toBe(money)
    expect(k.count).toBe(count)
    expect(k.price(1234.5)).toBe(money(1234.5))
    expect(k.when('2026-12-24T18:48:00Z')).toBe(when('2026-12-24T18:48:00Z'))
  })

  it('writes a German store\'s figures in euros with Western grouping', () => {
    const k = storeKpiFormats(false, createFormatters('en', { currency: 'EUR', timeZone: 'Europe/Berlin' }))
    expect(k.formatKpi(1234.5, 'money')).toBe('€1,235')
    expect(k.formatKpi(12.5, 'money')).toBe('€12.50')
    expect(k.formatKpi(213651, 'count')).toBe('213,651')
    expect(k.formatKpi(0.123, 'pct')).toBe('12.3%')
    expect(k.formatKpi(null, 'money')).toBe('-')
    expect(k.money(1234.567)).toBe('€1,235')
    expect(k.money(1234.567, 2)).toBe('€1,234.57')
    expect(k.money(undefined)).toBe('-')
    expect(k.price(19.95)).toBe('€19.95')
    expect(k.price(null)).toBe('-')
    expect(k.count(1234.6)).toBe('1,235')
    expect(k.when('2026-12-24T18:48:00Z')).toMatch(/^24 Dec 2026, 7:48.pm$/)
    expect(k.when(null)).toBe('-')
    for (const out of [k.formatKpi(2.5e6, 'money'), k.money(1e7), k.count(1e6)]) expect(out).not.toMatch(/Rs|₹|,\d\d,/)
  })
})
