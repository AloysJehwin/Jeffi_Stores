import { describe, it, expect } from 'vitest'
import { createFormatters } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { localDate, localValues } from '@controller/lib/outreach/template-values'

const words = async (locale: string) => [await getTranslator(locale, 'messaging'), createFormatters(locale)] as const

describe('workflow template values in the recipient language', () => {
  it('rewrites $date() output at the written wall-clock time', () => {
    const hi = createFormatters('hi')
    const at = localDate('05 Dec 2026, 03:00 PM', hi)!
    expect(at).toMatch(/05/)
    expect(at).toMatch(/2026/)
    expect(at).toMatch(/3:00/)
    expect(at).not.toMatch(/Dec/)
    expect(localDate('05 Dec 2026, 12:30 AM', createFormatters('en'))).toMatch(/12:30/)
    expect(localDate('31 Jan 2027', hi)).not.toMatch(/Jan|:/)
    expect(localDate('Rs. 1200', hi)).toBeNull()
    expect(localDate('05 Foo 2026', hi)).toBeNull()
  })

  it('translates the stock phrases and leaves names, codes, links and amounts', async () => {
    const [t, f] = await words('hi')
    const out = localValues({ '1': 'Ravi', '2': 'tomorrow, 05 Dec 2026, 03:00 PM', '3': 'https://meet.example/x', '4': 'Rs. 1200', '5': 'INV-7' }, t, f)
    expect(out['1']).toBe('Ravi')
    expect(out['2']).toMatch(/^कल, .*3:00/)
    expect(out['3']).toBe('https://meet.example/x')
    expect(out['4']).toBe('Rs. 1200')
    expect(out['5']).toBe('INV-7')
    expect(localValues({ '2': 'in one hour', '1': 'your items' }, t, f)).toEqual({ '2': 'एक घंटे में', '1': 'आपके सामान' })
  })
})
