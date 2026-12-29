// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseHours } from '@/lib/site/hours'
import { hoursInEnglish, hoursRows } from '@controller/lib/outreach/shops/hours'

describe('opening hours of the map', () => {
  it.each([
    ['Mo-Sa 10:00-20:00', 'Mon–Sat: 10:00 am–8:00 pm'],
    ['Mo-Sa 10:00-20:00; Su off', 'Mon–Sat: 10:00 am–8:00 pm, Sun: closed'],
    ['Mo-Fr 09:00-18:00, Sa 10:00-14:00', 'Mon–Fri: 9:00 am–6:00 pm, Sat: 10:00 am–2:00 pm'],
    ['Mo-Fr 10:00-13:00,16:00-20:00', 'Mon–Fri: 10:00 am–1:00 pm, 4:00 pm–8:00 pm'],
    ['Mo-Fr 09:00-12:00, 13:00-17:00', 'Mon–Fri: 9:00 am–12:00 pm, 1:00 pm–5:00 pm'],
    ['10:00-21:00', 'Mon–Sun: 10:00 am–9:00 pm'],
    ['Mo-Su 09:00-20:00; We off', 'Mon–Tue: 9:00 am–8:00 pm, Wed: closed, Thu–Sun: 9:00 am–8:00 pm'],
    ['Mo,We,Fr 09:00-17:00', 'Mon: 9:00 am–5:00 pm, Wed: 9:00 am–5:00 pm, Fri: 9:00 am–5:00 pm'],
    ['Sa-Mo off; Tu-Fr 10:00-17:00', 'Mon: closed, Tue–Fri: 10:00 am–5:00 pm, Sat–Sun: closed'],
    ['24/7', 'Mon–Sun: open 24 hours'],
    ['00:00-24:00', 'Mon–Sun: open 24 hours'],
    ['Fr-Sa 18:00-02:00', 'Fri–Sat: 6:00 pm–2:00 am'],
    ['Su closed', 'Sun: closed'],
    ['Mon-Sat: 9:30 AM – 7 pm', 'Mon–Sat: 9:30 am–7:00 pm'],
    ['Mo-Sa,PH 10:00-20:00; PH off', 'Mon–Sat: 10:00 am–8:00 pm'],
  ])('reads "%s"', (text, words) => expect(hoursInEnglish(text)).toBe(words))

  it.each([
    '', 'Mo-Sa', '09:00', '10-20', 'sunrise-sunset', 'Mo-Fr 09:00-18:00+', 'Mo-Fr 09:00-17:00; Sa "by appointment"', 'Apr-Sep: Mo-Fr 09:00-18:00', 'Mo[-1] off',
    'PH off', '10:00-25:30', '10:60-20:00', '13:00 pm-20:00', 'off 10:00-12:00',
    // Written wrong: 23 hours over midnight, the same hour twice, a day with two times.
    'Mo-Sa 10:00-09:00', '10:00-10:00', 'Mo-Fr 09:00-19:00,09:00-16:00', 'Mo-Su 09:30-19:30, Su 10:00-12:00',
  ])('never guesses at "%s"', text => expect(hoursInEnglish(text)).toBe(''))

  it('says the days and the clock in the reader’s language', () => {
    const rows = hoursRows('Mo-Sa 10:00-20:00; Su off', { locale: 'hi', closed: 'बंद', always: '24 घंटे खुला' })!
    expect(rows).toHaveLength(2)
    expect(rows[0].days).toMatch(/^सोम.*–शनि/)
    expect(rows[1].hours).toBe('बंद')
    expect(rows[0].hours).not.toMatch(/undefined|NaN/)
    expect(hoursRows(null, { locale: 'hi', closed: '', always: '' })).toBeNull()
  })

  it('is written as a site reads typed hours', () => {
    expect(parseHours(hoursInEnglish('Mo-Fr 10:00-13:00,16:00-20:00; Sa 10:00-14:00; Su off'))).toEqual([
      { label: 'Mon–Fri', value: '10:00 am–1:00 pm, 4:00 pm–8:00 pm' }, { label: 'Sat', value: '10:00 am–2:00 pm' }, { label: 'Sun', value: 'closed' },
    ])
  })
})
