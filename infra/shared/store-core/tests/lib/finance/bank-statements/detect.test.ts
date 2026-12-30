// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { listSupportedBanks } from '@/lib/finance/bank-statements'
import { BANKS } from '@/lib/finance/bank-statements/banks'
import { bankOfIfsc, detectBank, type DetectInput } from '@/lib/finance/bank-statements/detect'

const input = (o: Partial<DetectInput>): DetectInput => ({ ifsc: null, bic: null, text: '', labels: [], fileKind: 'csv', ...o })
const code = (o: Partial<DetectInput>) => detectBank(input(o)).bank?.code ?? null

describe('detectBank', () => {
  it.each(BANKS.map(b => [b.code, `${b.ifsc[0]}0001234`]))('knows %s by its IFSC %s', (bank, ifsc) => {
    expect(bankOfIfsc(ifsc)?.code).toBe(bank)
    expect(code({ ifsc })).toBe(bank)
  })

  it('reads an IFSC printed in the text', () => {
    expect(code({ text: 'Branch : ANNA NAGAR  IFSC Code : TMBL0000123' })).toBe('tmb')
  })

  it('reads the SWIFT code where it differs from the IFSC', () => {
    expect(code({ bic: 'SOININ55XXX' })).toBe('sib')
    expect(code({ bic: 'AXISINBB' })).toBe('axis')
    expect(code({ bic: 'HDFCINBB' })).toBe('hdfc')
  })

  it.each([
    ['UNION BANK OF INDIA', 'union'],
    ['Bank of India', 'boi'],
    ['Central Bank of India', 'central'],
    ['State Bank of India', 'sbi'],
    ['Indian Bank', 'indian'],
    ['Indian Overseas Bank', 'iob'],
    ['The South Indian Bank Ltd', 'sib'],
    ['TAMILNAD MERCANTILE BANK LTD', 'tmb'],
    ['Karur Vysya Bank', 'kvb'],
  ])('knows %s by name', (text, bank) => {
    expect(code({ text })).toBe(bank)
  })

  it('reads a header used by one bank only', () => {
    const labels = ['Transaction Date', 'Value Date', 'Description', 'Chq/Ref Number', 'Debit', 'Credit', 'Balance', 'Dr/Cr']
    const d = detectBank(input({ labels }))
    expect(d.bank?.code).toBe('kotak')
    expect(d.format).toBe('kotak-excel-csv')
  })

  it('names no bank from a header several banks use, but lists them', () => {
    const d = detectBank(input({ labels: ['Date', 'Particulars', 'Chq.No.', 'Withdrawals', 'Deposits', 'Balance'] }))
    expect(d.bank).toBeNull()
    expect(d.candidates).toEqual(expect.arrayContaining(['tmb', 'sib', 'karnataka', 'bob']))
  })

  it("picks the chosen bank's own longest layout", () => {
    const labels = ['TRAN DATE', 'VALUE_DATE', 'PARTICULARS', 'CHQ.NO.', 'WITHDRAWALS', 'DEPOSITS', 'BALANCE']
    expect(detectBank(input({ ifsc: 'TMBL0000123', labels, fileKind: 'pdf' })).format).toBe('tmb-branch-pdf')
  })

  it('lets the IFSC outrank a name in the text', () => {
    expect(code({ ifsc: 'KVBL0001234', text: 'NEFT from HDFC BANK' })).toBe('kvb')
  })

  it('follows the bank the user picked, with a warning when the file says otherwise', () => {
    const d = detectBank(input({ hint: 'icici', ifsc: 'HDFC0001234' }))
    expect(d.bank?.code).toBe('icici')
    expect(d.warnings[0]).toContain('HDFC Bank')
    expect(detectBank(input({ hint: 'generic', ifsc: 'HDFC0001234' })).bank?.code).toBe('hdfc')
    expect(detectBank(input({ hint: 'nobank', ifsc: 'HDFC0001234' })).bank?.code).toBe('hdfc')
  })
})

describe('listSupportedBanks', () => {
  const banks = listSupportedBanks()

  it('lists every bank once, with the generic reader last', () => {
    expect(banks).toHaveLength(BANKS.length + 1)
    expect(new Set(banks.map(b => b.code)).size).toBe(banks.length)
    expect(banks[banks.length - 1]).toMatchObject({ code: 'generic', confidence: 'inferred' })
    expect(banks[banks.length - 1].fileKinds).toEqual(['csv', 'xls', 'xlsx', 'pdf', 'txt', 'mt940', 'camt053', 'ofx'])
  })

  it('covers the banks asked for', () => {
    const want = ['tmb', 'sbi', 'hdfc', 'icici', 'axis', 'kotak', 'pnb', 'bob', 'canara', 'union', 'boi', 'indian', 'iob', 'central', 'uco',
      'idbi', 'indusind', 'yes', 'idfc', 'federal', 'sib', 'kvb', 'cub', 'rbl', 'au', 'equitas', 'dcb', 'bandhan', 'karnataka']
    expect(banks.map(b => b.code)).toEqual(expect.arrayContaining(want))
  })

  it('marks layouts with no published sample as inferred', () => {
    const by = Object.fromEntries(banks.map(b => [b.code, b.confidence]))
    expect(by.tmb).toBe('verified')
    for (const c of ['uco', 'rbl', 'au', 'equitas', 'kvb']) expect(by[c]).toBe('inferred')
    expect(banks.every(b => b.fileKinds.length > 0)).toBe(true)
  })
})
