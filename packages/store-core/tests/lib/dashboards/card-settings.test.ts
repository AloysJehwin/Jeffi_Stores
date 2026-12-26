import { describe, expect, it } from 'vitest'
import { checkLayout, checkWidget } from '@/lib/dashboards/layout'
import { formatValue } from '@/lib/dashboards/format'

const card = { id: 'paid', builtin: 'paid', type: 'tile', w: 1, h: 1 }

describe('settings of one card', () => {
  it('keeps what a card may be told', () => {
    const told = {
      ...card,
      extras: [{ measure: 'orders.placed', label: 'Placed' }],
      alerts: [{ op: 'lt', value: 10, tone: 'red' }],
      num: { short: true, decimals: 1 },
      size: 'l',
      show: { delta: false, spark: true },
      deltaAs: 'abs',
      tint: true,
      icon: 'cart',
      note: 'Without tax',
      link: '/admin/orders?tab=list',
    }
    expect(checkWidget(told)).toEqual(told)
  })

  it('drops what it may not', () => {
    const w = checkWidget({
      ...card,
      extras: Array.from({ length: 5 }, () => ({ measure: 'orders.placed' })),
      alerts: [{ op: 'is', value: 1, tone: 'red' }, { op: 'gt', value: 'x', tone: 'red' }],
      num: { short: 'yes', decimals: 7 },
      size: 'xl',
      show: { delta: true },
      tint: 'yes',
      icon: 'skull',
      note: '  ',
      link: 'https://example.com',
    })
    expect(w).toEqual({ ...card, extras: Array.from({ length: 3 }, () => ({ measure: 'orders.placed' })) })
    for (const link of ['//example.com', '/admin/../x', '/admin/orders#x', 'javascript:alert(1)', '/account']) expect(checkWidget({ ...card, link })!.link).toBeUndefined()
  })

  it('takes a third of a row as a width', () => {
    expect(checkWidget({ ...card, w: 't2' })!.w).toBe('t2')
    expect(checkWidget({ ...card, w: 't3' })!.w).toBe(1)
  })

  it('remembers which cards the page had', () => {
    expect(checkLayout({ widgets: [card], seen: ['paid', 'open', 'open', 7, 'a b'] })).toEqual({ v: 1, widgets: [card], seen: ['paid', 'open'] })
    expect(checkLayout({ widgets: [card] })).toEqual({ v: 1, widgets: [card] })
  })
})

describe('a card writes its numbers its own way', () => {
  it('in full as ever, unless told', () => {
    expect(formatValue(123456, 'money')).toBe('₹1,23,456')
    expect(formatValue(1234.5, 'count')).toBe('1,235')
    expect(formatValue(0.1234, 'pct')).toBe('12.3%')
  })

  it('short: thousands, lakhs and crores in India, thousands and millions elsewhere', () => {
    const short = { short: true } as const
    expect(formatValue(999, 'money', 'INR', short)).toBe('₹999')
    expect(formatValue(48120, 'money', 'INR', short)).toBe('₹48.1K')
    expect(formatValue(-123456, 'money', 'INR', short)).toBe('-₹1.2L')
    expect(formatValue(34500000, 'count', 'INR', { short: true, decimals: 2 })).toBe('3.45Cr')
    expect(formatValue(1234567, 'money', 'EUR', short)).toBe('€1.2M')
    expect(formatValue(123456, 'charge', 'EUR', short)).toBe('₹1.2L')
  })

  it('with the decimals asked for', () => {
    expect(formatValue(12.345, 'money', 'INR', { decimals: 2 })).toBe('₹12.35')
    expect(formatValue(0.1234, 'pct', 'INR', { decimals: 0 })).toBe('12%')
    expect(formatValue(4.26, 'rating', 'INR', { decimals: 2 })).toBe('4.26')
  })
})
