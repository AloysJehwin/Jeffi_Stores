// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { parseBankStatement } from '@/lib/finance/bank-statements'
import { csv, enc, failed, money, parsed } from './_fixtures'

const HEAD = ['Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance']

describe('limits and errors', () => {
  it('refuses a file over 15 MB', async () => {
    const r = await failed('big.csv', new Uint8Array(15 * 1024 * 1024 + 1).fill(0x61))
    expect(r).toMatchObject({ error: 'unreadable' })
    expect(r.detail).toContain('15 MB')
  })

  it.each([
    ['delimited', 'long.csv', ',', 'Date,Narration,Debit,Credit,Balance'],
    ['fixed-width', 'long.txt', '    ', 'Date          Narration          Debit    Credit    Balance'],
  ])('refuses a %s file over 50,000 rows', async (_kind, fileName, sep, head) => {
    const rows = Array.from({ length: 52_100 }, (_, i) => ['01/04/2024', `CASH${i}`, '', '1.00', `${i + 1}.00`].join(sep))
    const r = await failed(fileName, `${head}\n${rows.join('\n')}\n`)
    expect(r).toMatchObject({ error: 'unreadable' })
    expect(r.detail).toContain('50,000')
  })

  it.each([
    ['an empty file', 'x.csv', new Uint8Array(0), 'unreadable'],
    ['an image', 'x.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), 'unsupported_format'],
    ['a damaged workbook', 'x.xlsx', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]), 'unreadable'],
    ['text with no table', 'x.csv', enc('hello,world\nfoo,bar\n'), 'unsupported_format'],
  ])('refuses %s', async (_what, fileName, bytes, error) => {
    expect((await failed(fileName, bytes)).error).toBe(error)
  })

  it('names the banks it recognised when it finds no table', async () => {
    const r = await failed('x.csv', 'Account statement\nIFSC : HDFC0001234\nnothing here\n')
    expect(r).toMatchObject({ error: 'unsupported_format', candidates: ['hdfc'] })
  })

  it('says so when the table is empty', async () => {
    expect((await failed('x.csv', csv([['IFSC : HDFC0001234'], HEAD]))).error).toBe('no_transactions')
  })

  it('answers a bad input with an error, not an exception', async () => {
    const r = await parseBankStatement({ fileName: 'x.csv', bytes: 'not bytes' as unknown as Uint8Array })
    expect(r).toMatchObject({ ok: false, error: 'unreadable' })
  })
})

describe('untrusted cells', () => {
  it('strips spreadsheet formula prefixes from kept text, not from numbers', async () => {
    const s = await parsed('x.csv', csv([
      HEAD,
      ['01/04/2024', '=HYPERLINK("http://example.invalid","x")', '@SUM(1+1)', '', '10.00', '1,010.00'],
      ['02/04/2024', '+cmd|calc', '-000123', '5.00', '', '1,005.00'],
    ]))
    expect(s.lines.map(l => [l.description, l.reference])).toEqual([
      ['HYPERLINK("http://example.invalid","x")', 'SUM(1+1)'], ['cmd|calc', '-000123'],
    ])
    expect(s.lines[0].raw.Narration).toBe('HYPERLINK("http://example.invalid","x")')
    expect(JSON.stringify(s)).not.toMatch(/"[=+@]/)
  })

  it("keeps only the last four digits of the holder's account number, in narrations too", async () => {
    const s = await parsed('x.csv', csv([
      ['Account No : 0050100012345678'], HEAD,
      ['01/04/2024', 'TRF FROM 0050100012345678 SELF', '50100012345678', '', '10.00', '1,010.00'],
    ]))
    expect(s.accountNumberMasked).toBe('XXXX5678')
    expect(s.lines[0].description).toBe('TRF FROM XXXX5678 SELF')
    expect(s.lines[0].reference).toBe('XXXX5678')
    expect(JSON.stringify(s)).not.toContain('50100012345678')
  })

  it('keeps nothing longer than a cell may be', async () => {
    const s = await parsed('x.csv', csv([HEAD, ['01/04/2024', 'X'.repeat(5000), '', '', '10.00', '1,010.00']]))
    expect(s.lines[0].description.length).toBeLessThanOrEqual(1000)
  })
})

describe('balance checks', () => {
  it('warns at the line whose balance does not follow', async () => {
    const s = await parsed('x.csv', csv([
      HEAD,
      ['01/04/2024', 'BY CASH', '', '', '100.00', '1,100.00'],
      ['02/04/2024', 'ATM WDL', '', '50.00', '', '1,000.00'],
      ['03/04/2024', 'BY CASH', '', '', '10.00', '1,010.00'],
    ]))
    expect(s.warnings).toEqual([expect.stringContaining('at line 2')])
  })

  it('warns when the closing balance printed differs from the last line', async () => {
    const s = await parsed('x.csv', csv([
      HEAD, ['01/04/2024', 'BY CASH', '', '', '100.00', '1,100.00'], ['Closing Balance', '', '', '', '', '1,200.00'],
    ]))
    expect(s.closingBalancePaise).toBe(120000)
    expect(s.warnings).toEqual([expect.stringContaining('closing balance printed')])
  })

  it('nets a line with both a withdrawal and a deposit, and says so', async () => {
    const s = await parsed('x.csv', csv([HEAD, ['01/04/2024', 'REVERSAL', '', '30.00', '100.00', '1,070.00']]))
    expect(money(s)).toEqual([['2024-04-01', 0, 7000, 107000]])
    expect(s.warnings.join(' ')).toMatch(/both/i)
  })

  it('gives a line with no date the date of the line above, and says so', async () => {
    const s = await parsed('x.csv', csv([
      HEAD, ['01/04/2024', 'BY CASH', '', '', '100.00', '1,100.00'], ['', 'SMS CHARGES', '', '1.00', '', '1,099.00'],
    ]))
    expect(money(s)).toEqual([['2024-04-01', 0, 10000, 110000], ['2024-04-01', 100, 0, 109900]])
    expect(s.warnings.length).toBeGreaterThan(0)
  })

  it('reads an overdrawn balance as negative', async () => {
    const s = await parsed('x.csv', csv([
      ['Date', 'Narration', 'Debit', 'Credit', 'Balance'], ['01/04/2024', 'CHQ PAID', '1,500.00', '', '500.00 Dr'],
    ]))
    expect(money(s)).toEqual([['2024-04-01', 150000, 0, -50000]])
    expect(s.openingBalancePaise).toBe(100000)
  })
})
