// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { normLabel } from '@/lib/finance/bank-statements/cells'
import { findHeader, isHeaderRepeat, mapHeader, roleOf, settleMarkers } from '@/lib/finance/bank-statements/columns'

const role = (label: string) => roleOf(normLabel(label))

describe('roleOf', () => {
  it.each([
    ['Txn Date', 'date'], ['Tran Date', 'date'], ['TRAN DATE', 'date'], ['Post Date', 'date'], ['Date (Value Date)', 'date'],
    ['Value Dt', 'valueDate'], ['Val Dt', 'valueDate'], ['VALUE_DATE', 'valueDate'], ['Value Dat', 'valueDate'],
    ['Narration', 'description'], ['NARATION', 'description'], ['Particulars', 'description'], ['Remarks', 'description'],
    ['Transaction Remarks', 'description'], ['Transaction Reference', 'description'], ['Account Description', 'description'],
    ['Chq./Ref.No.', 'reference'], ['Ref No./Cheque No.', 'reference'], ['CHQ.NO.', 'reference'], ['Instr. ID', 'reference'],
    ['UTR Number', 'reference'], ['Cheque Details', 'reference'],
    ['Withdrawal Amt.', 'debit'], ['Withdrawls', 'debit'], ['Withdrawl', 'debit'], ['Withdrawal (Dr)', 'debit'], ['DR', 'debit'],
    ['Deposit Amt.', 'credit'], ['Deposit (Cr)', 'credit'], ['CR', 'credit'],
    ['Amount', 'amount'], ['Withdrawal (Dr)/ Deposit (Cr)', 'amount'], ['Amount (Dr/Cr)', 'amount'],
    ['Closing Balance', 'balance'], ['Balance (INR )', 'balance'], ['Running Balance', 'balance'], ['BAL', 'balance'],
    ['Dr/Cr', 'drcr'], ['Cr/Dr', 'drcr'], ['Transaction Type', 'marker'], ['Tran Type', 'marker'],
  ])('%s is %s', (label, want) => {
    expect(role(label)).toBe(want)
  })

  it('leaves serials and branch columns unmapped', () => {
    expect(role('S No.')).toBeNull()
    expect(role('Branch Name')).toBeNull()
  })
})

describe('mapHeader', () => {
  it('maps a two-column header', () => {
    const m = mapHeader(['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'])
    expect(m?.map).toMatchObject({ date: 0, description: 1, reference: 2, valueDate: 3, debit: 4, credit: 5, balance: 6 })
  })

  it('reads a DEBIT/CREDIT column with no other amount as the amount (Kotak current account)', () => {
    const m = mapHeader(['Transaction Date', 'Value Date', 'Transaction Details', 'Chq / Ref No.', 'DEBIT/CREDIT(₹)', 'Balance(₹)'])
    expect(m?.map).toMatchObject({ date: 0, valueDate: 1, description: 2, reference: 3, amount: 4, balance: 5 })
    expect(m?.markers).toEqual([])
  })

  it('takes a transaction id as the reference only when nothing better is there (Union Bank)', () => {
    expect(mapHeader(['S No', 'Date', 'Transaction Id', 'Remarks', 'Amount', 'Balance'])?.map.reference).toBe(2)
    expect(mapHeader(['Date', 'Remarks', 'Tran Id', 'UTR Number', 'Instr. ID', 'Withdrawals', 'Deposits', 'Balance'])?.map.reference).toBe(3)
  })

  it('maps the Indian Overseas Bank spelling', () => {
    const m = mapHeader(['DATE', 'CHQ NO', 'NARATION', 'COD', 'DEBIT', 'CREDIT', 'BALANCE'])
    expect(m?.map).toMatchObject({ date: 0, reference: 1, description: 2, debit: 4, credit: 5, balance: 6 })
  })

  it('refuses data rows and headers without money', () => {
    expect(mapHeader(['01/04/2024', 'UPI/409112345678/RAVI', '100.00', '1,000.00'])).toBeNull()
    expect(mapHeader(['Date', 'Particulars', 'Remarks'])).toBeNull()
  })
})

describe('settleMarkers', () => {
  const rows = (...vals: string[][]) => vals

  it('keeps a Dr/Cr column beside the balance as the balance side (Kotak Excel)', () => {
    const m = mapHeader(['Transaction Date', 'Value Date', 'Description', 'Chq/Ref Number', 'Debit', 'Credit', 'Balance', 'Dr/Cr'])!
    const map = settleMarkers(m, rows(['01-04-2024', '01-04-2024', 'UPI', '', '', '10.00', '1,010.00', 'CR']))
    expect(map.balanceDrcr).toBe(7)
    expect(map.drcr).toBeUndefined()
  })

  it('ignores a type column away from the balance when debit and credit are separate (IOB mPassbook)', () => {
    const m = mapHeader(['Date (Value Date)', 'Particulars', 'Ref No/Cheque No', 'Transaction Type', 'Debit', 'Credit', 'Balance'])!
    const map = settleMarkers(m, rows(['01-04-2024', 'UPI', '', 'CR', '', '10.00', '1,010.00']))
    expect(map.balanceDrcr).toBeUndefined()
    expect(map.drcr).toBeUndefined()
  })

  it('splits amount and balance markers', () => {
    const m = mapHeader(['Date', 'Description', 'Amount', 'Dr/Cr', 'Balance', 'Dr/Cr'])!
    const map = settleMarkers(m, rows(['01-04-2024', 'UPI', '10.00', 'DR', '990.00', 'CR']))
    expect(map).toMatchObject({ amount: 2, drcr: 3, balance: 4, balanceDrcr: 5 })
  })

  it('drops a marker column whose values are not Dr/Cr', () => {
    const m = mapHeader(['Date', 'Particulars', 'Tran Type', 'Amount', 'Balance'])!
    const map = settleMarkers(m, rows(['01-04-2024', 'UPI', 'TFR', '10.00', '990.00'], ['02-04-2024', 'NEFT', 'CLG', '5.00', '985.00']))
    expect(map.drcr).toBeUndefined()
  })
})

describe('findHeader', () => {
  it('skips the preamble', () => {
    const found = findHeader([
      ['HDFC BANK Ltd.'], ['Account No : 50100012345678'], [],
      ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
      ['01/04/24', 'UPI-RAVI', '', '01/04/24', '10.00', '', '990.00'],
    ])
    expect(found).toMatchObject({ index: 3, span: 1 })
  })

  it('joins a header printed over two rows', () => {
    const found = findHeader([
      ['Txn', 'Particulars', 'Withdrawal', 'Deposit', 'Running'],
      ['Date', '', 'Amt', 'Amt', 'Balance'],
      ['01/04/2024', 'UPI', '10.00', '', '990.00'],
    ])
    expect(found).toMatchObject({ index: 0, span: 2 })
    expect(found?.match.map).toMatchObject({ date: 0, description: 1, debit: 2, credit: 3, balance: 4 })
  })

  it('knows a header repeated on a later page', () => {
    const labels = ['Date', 'Particulars', 'Withdrawals', 'Deposits', 'Balance']
    expect(isHeaderRepeat(['DATE', 'PARTICULARS', 'WITHDRAWALS', 'DEPOSITS', 'BALANCE'], labels)).toBe(true)
    expect(isHeaderRepeat(['01/04/2024', 'UPI', '10.00', '', '990.00'], labels)).toBe(false)
  })
})
