// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { cleanText, defuse, normLabel } from '@/lib/finance/bank-statements/cells'
import { datesIn, maskAccount, parseAmount, parseDate } from '@/lib/finance/bank-statements/values'

describe('parseAmount', () => {
  it.each([
    ['1,23,456.78', 12345678, null],
    ['123,456.78', 12345678, null],
    ['1234.5', 123450, null],
    ['₹ 1,234.00', 123400, null],
    ['Rs. 500', 50000, null],
    ['INR 2,500.00', 250000, null],
    ['1,234.00 Cr', 123400, 'cr'],
    ['2,64,457.00Cr', 26445700, 'cr'],
    ['500.00(Dr)', 50000, 'dr'],
    ['Dr 75.00', 7500, 'dr'],
    ['(1,234.00)', -123400, null],
    ['-1,234.00', -123400, null],
    ['1,234.00-', -123400, null],
    ['-2,03,121.08', -20312108, null],
    ['1.5e3', 150000, null],
    ['0.005', 1, null],
  ] as const)('%s', (cell, paise, mark) => {
    expect(parseAmount(cell)).toEqual({ paise, mark })
  })

  it.each(['-', 'NIL', 'null', '—'])('reads %s as zero', cell => {
    expect(parseAmount(cell)).toEqual({ paise: 0, mark: null })
  })

  it.each(['', 'abc', '12,34,5', '1,2345.00', 'Cr', 'UPI/123456'])('rejects %s', cell => {
    expect(parseAmount(cell)).toBeNull()
  })
})

describe('parseDate', () => {
  it.each([
    ['01/04/2024', '2024-04-01'],
    ['1-4-24', '2024-04-01'],
    ['01.04.2024', '2024-04-01'],
    ['03-Sep-2023', '2023-09-03'],
    ['04-JAN-17', '2017-01-04'],
    ['5 Jul 2023', '2023-07-05'],
    ['August 04, 2025', '2025-08-04'],
    ['Apr 1, 2024', '2024-04-01'],
    ['2024-04-01', '2024-04-01'],
    ['2024-04-01T10:22:00', '2024-04-01'],
    ['01/04/2024 10:22:31 AM', '2024-04-01'],
    ['30-JUN-2017 (30-JUN-2017)', '2017-06-30'],
    ['20240401', '2024-04-01'],
    ['01042024', '2024-04-01'],
  ])('%s', (cell, iso) => {
    expect(parseDate(cell)).toBe(iso)
  })

  it('reads month first only when asked', () => {
    expect(parseDate('04/01/2024')).toBe('2024-01-04')
    expect(parseDate('04/01/2024', 'mdy')).toBe('2024-04-01')
  })

  it.each(['31/02/2024', '13/13/2024', 'B/F', '1234', '01/04/1899', 'Opening Balance'])('rejects %s', cell => {
    expect(parseDate(cell)).toBeNull()
  })

  it('reads spreadsheet serial numbers only from workbooks', () => {
    expect(parseDate('45383', 'dmy', true)).toBe('2024-04-01')
    expect(parseDate('45383')).toBeNull()
  })

  it('finds the dates written in a line', () => {
    expect(datesIn('Statement From : 01/04/2024 To : 30/04/2024')).toEqual(['2024-04-01', '2024-04-30'])
    expect(datesIn('for the period April 1, 2024 - April 30, 2024')).toEqual(['2024-04-01', '2024-04-30'])
  })
})

describe('maskAccount', () => {
  it('keeps only the last four digits', () => {
    expect(maskAccount('50100012345678')).toBe('XXXX5678')
    expect(maskAccount('5010 0012 3456 78')).toBe('XXXX5678')
    expect(maskAccount('XXXXXX1234')).toBe('XXXX1234')
  })

  it.each(['1234', 'ABC123456', 'XXXXXXXX', ''])('rejects %s', raw => {
    expect(maskAccount(raw)).toBeNull()
  })
})

describe('cells', () => {
  it('collapses whitespace and drops control characters', () => {
    expect(cleanText('  UPI\u0000/123 \n  RAVI\u200b ')).toBe('UPI/123 RAVI')
    expect(cleanText(null)).toBe('')
    expect(cleanText('x'.repeat(50), 10)).toBe('x'.repeat(10))
  })

  it('unwraps spreadsheet text forcing', () => {
    expect(cleanText('="0012345"')).toBe('0012345')
    expect(cleanText('_00000012345678901')).toBe('00000012345678901')
  })

  it.each([
    ['=HYPERLINK("http://example.invalid")', 'HYPERLINK("http://example.invalid")'],
    ['+cmd|calc', 'cmd|calc'],
    ['@SUM(1+1)', 'SUM(1+1)'],
    ['=+-@x', 'x'],
    ['-1,234.00', '-1,234.00'],
    ['+500.00 Cr', '+500.00 Cr'],
    ['UPI/123', 'UPI/123'],
  ])('defuses %s', (cell, out) => {
    expect(defuse(cell)).toBe(out)
  })

  it.each([
    ['Chq./Ref.No.', 'chq/ref no'],
    ['Withdrawal Amount (INR )', 'withdrawal amount'],
    ['Balance(₹)', 'balance'],
    ['VALUE_DATE', 'value date'],
    ['Date*', 'date'],
    ['Chq / Ref number', 'chq/ref number'],
    ['Withdrawal (Dr)/ Deposit (Cr)', 'withdrawal (dr)/deposit (cr)'],
  ])('normalises the label %s', (label, out) => {
    expect(normLabel(label)).toBe(out)
  })
})
