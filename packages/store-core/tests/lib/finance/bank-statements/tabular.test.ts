// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { BANKS } from '@/lib/finance/bank-statements/banks'
import { mapHeader } from '@/lib/finance/bank-statements/columns'
import { csv, money, parsed, tsv, workbook, enc } from './_fixtures'

// Every published header layout, filled with the same two lines: a Razorpay NEFT in, a Shiprocket UPI out.
const SAMPLE = [
  { date: '02/04/2024', side: 'cr', amount: '2,500.00', balance: '12,500.00', desc: 'NEFT-HDFCN52024040212345678-RAZORPAY SOFTWARE PVT LTD' },
  { date: '03/04/2024', side: 'dr', amount: '500.00', balance: '12,000.00', desc: 'UPI/DR/409212345678/SHIPROCKET/YESB/shiprocket@yesbank/Pay' },
] as const

function sampleRows(labels: string[]): string[][] {
  const m = mapHeader(labels)
  if (!m) throw new Error(`no header in ${labels.join(' | ')}`)
  const roleAt = new Map(Object.entries(m.map).map(([role, i]) => [i, role]))
  const two = m.map.debit != null && m.map.credit != null
  const sided = m.markers.length > 0
  return SAMPLE.map(r => labels.map((_, i) => {
    const side = r.side === 'cr' ? 'CR' : 'DR'
    if (m.markers.includes(i)) return two && m.map.balance != null && Math.abs(i - m.map.balance) === 1 ? 'CR' : side
    switch (roleAt.get(i)) {
      case 'date': case 'valueDate': return r.date
      case 'description': return r.desc
      case 'reference': return ''
      case 'debit': return r.side === 'dr' ? r.amount : ''
      case 'credit': return r.side === 'cr' ? r.amount : ''
      case 'amount': return sided ? r.amount : `${r.amount} ${r.side === 'cr' ? 'Cr' : 'Dr'}`
      case 'balance': return r.balance
      default: return 'X1'
    }
  }))
}

// A signature may name only the columns seen in a sample (KVB): the rest of a full header is added.
const full = (labels: string[]) => (mapHeader(labels) ? labels : [...labels, 'debit', 'balance'])
const layouts = BANKS.flatMap(b => b.formats.map(f => ({ bank: b.code, ifsc: `${b.ifsc[0]}0001234`, id: f.id, labels: full(f.labels) })))

describe('published layouts', () => {
  it.each(layouts)('$bank $id', async ({ bank, ifsc, id, labels }) => {
    const file = csv([
      ['Statement of account'], ['Account Number : 123456789012'], [`IFSC Code : ${ifsc}`],
      ['Statement From : 01/04/2024 To : 30/04/2024'], [], labels, ...sampleRows(labels),
    ])
    const s = await parsed('statement.csv', file)
    expect(s).toMatchObject({
      bankCode: bank, format: `${id}-csv`, fileKind: 'csv', accountNumberMasked: 'XXXX9012', ifsc,
      periodFrom: '2024-04-01', periodTo: '2024-04-30', openingBalancePaise: 1000000, closingBalancePaise: 1200000, warnings: [],
    })
    expect(money(s)).toEqual([['2024-04-02', 0, 250000, 1250000], ['2024-04-03', 50000, 0, 1200000]])
    expect(s.lines[0]).toMatchObject({ channel: 'neft', counterpartyBrand: 'razorpay' })
    expect(s.lines[1]).toMatchObject({ channel: 'upi', utr: '409212345678', counterpartyBrand: 'shiprocket' })
  })

  it.each(BANKS.filter(b => !b.formats.length).map(b => [b.code, `${b.ifsc[0]}0001234`]))(
    'reads %s, with no published layout, through the generic reader', async (bank, ifsc) => {
      const s = await parsed('statement.csv', csv([
        [`IFSC : ${ifsc}`], ['Tran Date', 'Narration', 'Debit', 'Credit', 'Balance'], ['02/04/2024', 'BY CASH', '', '100.00', '1,100.00'],
      ]))
      expect(s).toMatchObject({ bankCode: bank, format: 'generic-csv' })
      expect(money(s)).toEqual([['2024-04-02', 0, 10000, 110000]])
    },
  )
})

const HDFC = csv([
  ['HDFC BANK Ltd.'], ['Account Branch : ANNA NAGAR'], ['A/C Holder Name : MR ARUN KUMAR'], ['Account No : 50100012345678'],
  ['IFSC : HDFC0001234'], ['Statement From : 01/04/2024 To : 30/04/2024'],
  ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
  ['01/04/24', 'UPI-RAVI SHANKAR-ravi.s@okhdfcbank-HDFC0000123-409112345678-RENT', '0000409112345678', '01/04/24', '15,000.00', '', '85,000.00'],
  ['02/04/24', 'NEFT CR-HDFC0000001-RAZORPAY SOFTWARE PVT LTD-SAMPLE STORES-HDFCN52024040212345678', 'HDFCN52024040212345678', '02/04/24', '', '1,23,456.78', '2,08,456.78'],
  ['03/04/24', 'IMPS-409312345678-DELHIVERY LIMITED-ICIC-XXXXXXX1234-COD REMIT', '0000409312345678', '03/04/24', '', '5,000.00', '2,13,456.78'],
  ['04/04/24', 'TRF FROM 50100012345678 SELF', '', '04/04/24', '1,000.00', '', '2,12,456.78'],
  ['05/04/24', 'GST CHALLAN CPIN 24043300012345', '', '05/04/24', '18,000.00', '', '1,94,456.78'],
  ['STATEMENT SUMMARY :-'], ['Opening Balance', 'Dr Count', 'Cr Count', 'Debits', 'Credits', 'Closing Bal'],
  ['1,00,000.00', '3', '2', '34,000.00', '1,28,456.78', '1,94,456.78'],
])

describe('bank exports', () => {
  it('reads an HDFC net banking file', async () => {
    const s = await parsed('Acct_Statement_XX5678.csv', HDFC)
    expect(s).toMatchObject({
      bankCode: 'hdfc', bankName: 'HDFC Bank', format: 'hdfc-netbanking-csv', accountNumberMasked: 'XXXX5678', ifsc: 'HDFC0001234',
      accountHolder: 'MR ARUN KUMAR', currency: 'INR', openingBalancePaise: 10000000, closingBalancePaise: 19445678, warnings: [],
    })
    expect(s.lines).toHaveLength(5)
    expect(s.lines[0]).toMatchObject({
      index: 1, txnDate: '2024-04-01', valueDate: '2024-04-01', reference: '0000409112345678', debitPaise: 1500000, creditPaise: 0,
      channel: 'upi', utr: '409112345678', counterparty: 'RAVI SHANKAR', counterpartyVpa: 'ravi.s@okhdfcbank',
    })
    expect(s.lines[1]).toMatchObject({ counterpartyKind: 'payment_gateway', counterpartyBrand: 'razorpay', utr: 'HDFCN52024040212345678' })
    expect(s.lines[2]).toMatchObject({ counterpartyKind: 'courier_cod', counterpartyBrand: 'delhivery' })
    expect(s.lines[4]).toMatchObject({ channel: 'tax', counterpartyBrand: 'gst' })
    expect(s.lines[0].raw).toMatchObject({ Date: '01/04/24', 'Withdrawal Amt.': '15,000.00' })
  })

  it('reads the HDFC delimited text export, zeros on the empty side', async () => {
    const pad = (cells: string[], widths: number[]) => cells.map((c, i) => ` ${c}`.padEnd(widths[i])).join(',')
    const w = [10, 90, 10, 20, 20, 25, 16]
    const text = '\n' + [
      pad(['Date', 'Narration', 'Value Dat', 'Debit Amount', 'Credit Amount', 'Chq/Ref Number', 'Closing Balance'], w),
      pad(['01/04/24', 'UPI-RAVI SHANKAR-ravi.s@okhdfcbank-HDFC0000123-409112345678-RENT', '01/04/24', '15000.00', '0.00', '0000409112345678', '85000.00'], w),
      pad(['02/04/24', 'NEFT CR-HDFC0000001-RAZORPAY SOFTWARE PVT LTD-SAMPLE STORES-HDFCN52024040212345678', '02/04/24', '0.00', '123456.78', 'HDFCN52024040212345678', '208456.78'], w),
    ].join('\n') + '\n'
    const s = await parsed('Statement.txt', text)
    expect(s).toMatchObject({ bankCode: 'hdfc', format: 'hdfc-delimited-txt', fileKind: 'txt', warnings: [] })
    expect(money(s)).toEqual([['2024-04-01', 1500000, 0, 8500000], ['2024-04-02', 0, 12345678, 20845678]])
  })

  it('reads an SBI "Excel" that is tab-separated text', async () => {
    const file = tsv([
      ['Account Name       :', 'Mr. Test Holder'], ['Address            :', '1 Sample Road'], ['     ', 'Sample Nagar'],
      ['Account Number     :', '_00000012345678901'], ['CIF No.          :', '_00000000123'],
      ['IFS (Indian Financial System) Code         :', 'SBIN0001234'], ['Balance on 1 Apr 2024        :', '10,000.00'],
      ['Start Date          :', '1 Apr 2024'], ['End Date            :', '30 Apr 2024'],
      ['Txn Date', 'Value Date', 'Description', 'Ref No./Cheque No.', '        Debit', 'Credit', 'Balance', ''],
      ['1 Apr 2024', '1 Apr 2024', '   BY TRANSFER-NEFT*HDFC0000001*N092241234567*AMAZON SELLER SERVICES--', 'TRANSFER FROM 3199999999999', ' ', '2,500.00', '12,500.00'],
      ['2 Apr 2024', '2 Apr 2024', '   TO TRANSFER-UPI/DR/409212345678/SHIPROCKET/YESB/shiprocket@yesbank/Paym--', 'TRANSFER TO 4897694162092', '500.00', ' ', '12,000.00'],
      ['3 Apr 2024', '3 Apr 2024', '   CSH WDL ATM SELF', ' ', '1,000.00', ' ', '11,000.00'],
      [''], ['**This is a computer generated statement and does not require a signature'],
    ])
    const s = await parsed('1234567890_statement.xls', file)
    expect(s).toMatchObject({
      bankCode: 'sbi', format: 'sbi-netbanking-xls', fileKind: 'xls', accountNumberMasked: 'XXXX8901', accountHolder: 'Mr. Test Holder',
      periodFrom: '2024-04-01', periodTo: '2024-04-30', openingBalancePaise: 1000000, closingBalancePaise: 1100000, warnings: [],
    })
    expect(s.lines.map(l => [l.channel, l.utr, l.counterpartyBrand])).toEqual([
      ['neft', 'N092241234567', 'amazon'], ['upi', '409212345678', 'shiprocket'], ['atm', null, null],
    ])
  })

  it('reads an SBI YONO file, credit before debit', async () => {
    const s = await parsed('yono.csv', csv([
      ['State Bank of India'], ['Account No : XXXXXXX8901'],
      ['Date', 'Transaction Reference', 'Ref No./Chq No.', 'Credit', 'Debit', 'Balance'],
      ['01-12-2025', 'UPI/CR/533512345678/RAVI KUMAR/SBIN/ravi@oksbi/UPI', '533512345678', '250.00', '', '1,250.00'],
      ['02-12-2025', 'UPI/DR/533612345678/SAMPLE STORE/HDFC/store@okhdfcbank/UPI', '533612345678', '', '50.00', '1,200.00'],
    ]))
    expect(s).toMatchObject({ bankCode: 'sbi', format: 'sbi-yono-csv', accountNumberMasked: 'XXXX8901', warnings: [] })
    expect(money(s)).toEqual([['2025-12-01', 0, 25000, 125000], ['2025-12-02', 5000, 0, 120000]])
  })

  it.each(['xlsx', 'biff8', 'xlml'] as const)('reads an ICICI workbook (%s)', async bookType => {
    const bytes = workbook([
      ['ICICI Bank'], [], ['Account Number', '000401234567'], ['Account Name', 'SAMPLE TRADERS'],
      ['Transactions List - From 01/04/2024 To 30/04/2024'], [],
      ['S No.', 'Value Date', 'Transaction Date', 'Cheque Number', 'Transaction Remarks', 'Withdrawal Amount (INR )', 'Deposit Amount (INR )', 'Balance (INR )'],
      [1, new Date(Date.UTC(2024, 3, 1)), new Date(Date.UTC(2024, 3, 1)), '-', 'UPI/409112345678/Payment from Ph/abc@ybl/YES BANK LIMITED', 0, 1500.5, 11500.5],
      [2, '02/04/2024', '02/04/2024', '-', 'NEFT-AXISCN0123456789-ECOM EXPRESS PRIVATE LIMITED-COD', 0, 2000, 13500.5],
      [3, '03/04/2024', '03/04/2024', '123456', '=HYPERLINK("http://example.invalid")', 500, 0, 13000.5],
      [4, '04/04/2024', '04/04/2024', '-', 'ACH/TDS/CBDT/2024', 1000, 0, 12000.5],
    ], bookType)
    const s = await parsed(bookType === 'xlsx' ? 'OpTransactionHistory.xlsx' : 'OpTransactionHistory.xls', bytes)
    expect(s).toMatchObject({
      bankCode: 'icici', format: bookType === 'xlsx' ? 'icici-netbanking-xlsx' : 'icici-netbanking-xls',
      accountNumberMasked: 'XXXX4567', accountHolder: 'SAMPLE TRADERS', openingBalancePaise: 1000000, closingBalancePaise: 1200050, warnings: [],
    })
    expect(money(s)).toEqual([
      ['2024-04-01', 0, 150050, 1150050], ['2024-04-02', 0, 200000, 1350050], ['2024-04-03', 50000, 0, 1300050], ['2024-04-04', 100000, 0, 1200050],
    ])
    expect(s.lines[1]).toMatchObject({ counterpartyKind: 'courier_cod', counterpartyBrand: 'ecomexpress' })
    expect(s.lines[2]).toMatchObject({ description: 'HYPERLINK("http://example.invalid")', reference: '123456' })
    expect(s.lines[3]).toMatchObject({ channel: 'tax', counterpartyBrand: 'tds' })
  })

  it('reads dates a workbook keeps as serial numbers', async () => {
    const s = await parsed('stmt.xlsx', workbook([
      ['Txn Date', 'Description', 'Debit', 'Credit', 'Balance'], [45383, 'BY CASH', '', 100, 1100], [45384, 'ATM WDL', 50, '', 1050],
    ]))
    expect(money(s)).toEqual([['2024-04-01', 0, 10000, 110000], ['2024-04-02', 5000, 0, 105000]])
  })

  it('reads an Axis "Excel" that is an HTML table', async () => {
    const html = `<html><body><table><tr><td>Axis Bank Ltd</td></tr><tr><td>Statement of Account No - 912010012345678 for the period (From : 01-04-2024 To : 30-04-2024)</td></tr></table>
<table border=1><tr><th>SRL NO</th><th>Tran Date</th><th>CHQNO</th><th>PARTICULARS</th><th>DR</th><th>CR</th><th>BAL</th><th>SOL</th></tr>
<tr><td>1</td><td>01-04-2024</td><td></td><td>UPI/P2M/409112345678/RAZORPAY/Axis Bank</td><td>250.00</td><td></td><td>9750.00</td><td>123</td></tr>
<tr><td>2</td><td>02-04-2024</td><td></td><td>NEFT/AXIOMA1234567890/XPRESSBEES LOGISTICS SOLUTIONS</td><td></td><td>1,000.00</td><td>10750.00</td><td>123</td></tr>
</table></body></html>`
    const s = await parsed('stmt.xls', html)
    expect(s).toMatchObject({ bankCode: 'axis', format: 'axis-netbanking-xls', fileKind: 'xls', accountNumberMasked: 'XXXX5678', periodFrom: '2024-04-01', warnings: [] })
    expect(s.lines.map(l => l.counterpartyBrand)).toEqual(['razorpay', 'xpressbees'])
  })

  it('reads a fixed-width text report with a narration over two lines', async () => {
    const row = (d: string, p: string, w: string, dep: string, b: string) => ` ${d.padEnd(12)}${p.padEnd(36)}${w.padStart(11)}     ${dep.padStart(11)}     ${b.padStart(11)}`
    const text = [
      '                       SAMPLE BANK LTD',
      ' STATEMENT OF ACCOUNT    A/C NO: 123456789012   IFSC: KVBL0001234',
      row('DATE', 'PARTICULARS', 'WITHDRAWALS', 'DEPOSITS', 'BALANCE'),
      row('01/04/2024', 'OPENING BALANCE', '', '', '1,000.00'),
      row('02/04/2024', 'BY CLG CHQ 000777 SAMPLE CO', '', '5,000.00', '6,000.00'),
      row('03/04/2024', 'TO IMPS/P2A/409312345678/FRIEND', '200.00', '', '5,800.00'),
      row('', '    REMARKS LUNCH', '', '', ''),
    ].join('\n') + '\n'
    const s = await parsed('stmt.txt', text)
    expect(s).toMatchObject({ bankCode: 'kvb', fileKind: 'txt', accountNumberMasked: 'XXXX9012', openingBalancePaise: 100000, warnings: [] })
    expect(money(s)).toEqual([['2024-04-02', 0, 500000, 600000], ['2024-04-03', 20000, 0, 580000]])
    expect(s.lines[1].description).toBe('TO IMPS/P2A/409312345678/FRIEND REMARKS LUNCH')
  })

  it('reads a KVB "Excel" with forced-text numbers, float cheque numbers and times', async () => {
    const s = await parsed('kvb.xls', csv([
      ['Account Number', '="1234567890123456"'], ['Account Name', 'SAMPLE STORES'],
      ['Transaction Date', 'Value Date', 'Cheque No.', 'Description', 'Debit', 'Credit', 'Balance'],
      ['02-04-2024 10:15:22', '02-04-2024', '', 'NEFT-AXISCN0123456789-SAMPLE TRADERS-CHENNAI', '', '5,000.00', '15,000.00'],
      ['03-04-2024 16:40:05', '03-04-2024', '123456.0', 'CHQ PAID SAMPLE SUPPLIER', '2,000.00', '', '13,000.00'],
    ]))
    expect(s).toMatchObject({ format: 'kvb-csv-xls', accountNumberMasked: 'XXXX3456', accountHolder: 'SAMPLE STORES', warnings: [] })
    expect(money(s)).toEqual([['2024-04-02', 0, 500000, 1500000], ['2024-04-03', 200000, 0, 1300000]])
    expect(s.lines[1].reference).toBe('123456')
  })

  it('reads an Indian Bank DEPOSIT(S) header and stops at the Available Balance line', async () => {
    const s = await parsed('statement.csv', csv([
      ['Account Number', '1234567890'], ['Branch IFSC', 'IDIB0001234'],
      ['TRANSACTION DATE', 'PARTICULARS', 'WITHDRAWALS', 'DEPOSIT(S)', 'BALANCE'],
      ['02/04/2024', 'UPI/409212345678/RAVI KUMAR', '', '2,500.00', '12,500.00'],
      ['03/04/2024', 'NEFT/SAMPLE SUPPLIER/IDIBN24094123456', '500.00', '', '12,000.00'],
      ['Available Balance', '', '', '11,800.00', ''],
    ]))
    expect(s).toMatchObject({ bankCode: 'indian', format: 'indian-pdf-csv', warnings: [] })
    expect(money(s)).toEqual([['2024-04-02', 0, 250000, 1250000], ['2024-04-03', 50000, 0, 1200000]])
  })

  it('stops at the PNB disclaimer', async () => {
    const s = await parsed('statement.csv', csv([
      ['Date', 'Narration', 'Debit', 'Credit', 'Balance'],
      ['02/04/2024', 'BY CASH', '', '100.00', '1,100.00'],
      ['Unless constituent notifies the bank immediately of any discrepancy found by him in this statement'],
      ['', 'SAMPLE NOTICE', '', '50.00', ''],
    ]))
    expect(money(s)).toEqual([['2024-04-02', 0, 10000, 110000]])
    expect(s.warnings).toEqual([])
  })

  it('takes the cheque number from a Canara "Chq:" line', async () => {
    const s = await parsed('canara.csv', csv([
      ['IFSC Code : CNRB0001234'], ['Date', 'Particulars', 'Deposits', 'Withdrawals', 'Balance'],
      ['01-04-2024', 'UPI/CR/409112345678/RAVI KUMAR/SBIN/ravi@oksbi/UPI', '1,000.00', '', '11,000.00'], ['', 'Chq: 0', '', '', ''],
      ['02-04-2024', 'BY CLG SAMPLE TRADERS', '', '500.00', '10,500.00'], ['', 'Chq: 000123', '', '', ''],
    ]))
    expect(s).toMatchObject({ bankCode: 'canara', format: 'canara-netbanking-csv', warnings: [] })
    expect(s.lines.map(l => [l.description, l.reference])).toEqual([
      ['UPI/CR/409112345678/RAVI KUMAR/SBIN/ravi@oksbi/UPI', null], ['BY CLG SAMPLE TRADERS', '000123'],
    ])
  })

  it('reads an Indian Overseas Bank file, balances without commas', async () => {
    const s = await parsed('iob.csv', csv([
      ['INDIAN OVERSEAS BANK'], ['DATE', 'CHQ NO', 'NARATION', 'COD', 'DEBIT', 'CREDIT', 'BALANCE'],
      ['01-APR-2024', '', 'UPI/409112345678/RAVI KUMAR/ravi@okaxis', 'TRF', '', '1500.00', '11500.00'],
      ['02-APR-2024', '000045', 'CHQ PAID SAMPLE TRADERS', 'CLG', '500.00', '', '11000.00'],
    ]))
    expect(s).toMatchObject({ bankCode: 'iob', format: 'iob-pdf-csv', warnings: [] })
    expect(money(s)).toEqual([['2024-04-01', 0, 150000, 1150000], ['2024-04-02', 50000, 0, 1100000]])
    expect(s.lines[1].reference).toBe('000045')
  })

  it('reads a Union Bank file listed newest first', async () => {
    const s = await parsed('union.csv', csv([
      ['UNION BANK OF INDIA'], ['Date', 'Remarks', 'Tran Id', 'UTR Number', 'Instr. ID', 'Withdrawals', 'Deposits', 'Balance'],
      ['05/04/2024', 'NEFT:FLIPKART INTERNET PRIVATE LIMITED', 'S3', 'UTIBN52024040500001234', '', '', '1,000.00', '12,000.00'],
      ['03/04/2024', 'UPI/DR/409312345678/SAMPLE STORE/HDFC', 'S2', '', '', '500.00', '', '11,000.00'],
      ['02/04/2024', 'BY CASH', 'S1', '', '', '', '1,500.00', '11,500.00'],
    ]))
    expect(s).toMatchObject({ bankCode: 'union', openingBalancePaise: 1000000, closingBalancePaise: 1200000, warnings: [] })
    expect(s.lines.map(l => l.txnDate)).toEqual(['2024-04-05', '2024-04-03', '2024-04-02'])
    expect(s.lines[0]).toMatchObject({ reference: 'UTIBN52024040500001234', utr: 'UTIBN52024040500001234', counterpartyBrand: 'flipkart' })
  })

  it('keeps one copy of a cut narration printed again in full (Bank of Baroda)', async () => {
    const s = await parsed('bob.csv', csv([
      ['Bank of Baroda'], ['Date', 'Narration', 'Chq No', 'Withdrawal (Dr)', 'Deposit (Cr)', 'Balance'],
      ['01/04/2024', 'NEFT-HDFCN5202404', '', '', '2,500.00', '12,500.00'],
      ['', 'NEFT-HDFCN52024040212345678-RAZORPAY SOFTWARE', '', '', '', ''],
    ]))
    expect(s.lines[0].description).toBe('NEFT-HDFCN52024040212345678-RAZORPAY SOFTWARE')
    expect(s.lines[0].counterpartyBrand).toBe('razorpay')
  })

  it('reads a Kotak current account, one signed amount column', async () => {
    const s = await parsed('kotak.csv', csv([
      ['Kotak Mahindra Bank'], ['Transaction Date', 'Value Date', 'Transaction Details', 'Chq / Ref No.', 'DEBIT/CREDIT(₹)', 'Balance(₹)'],
      ['01-04-2024', '01-04-2024', 'UPI/MEESHO/409112345678/Payment', 'UPI-409112345678', '1,000.00(Cr)', '11,000.00(Cr)'],
      ['02-04-2024', '02-04-2024', 'PAYU PAYMENTS PVT LTD NEFT', 'NEFT-KKBKH2409212345', '500.00(Dr)', '10,500.00(Cr)'],
    ]))
    expect(s).toMatchObject({ bankCode: 'kotak', format: 'kotak-current-csv', warnings: [] })
    expect(money(s)).toEqual([['2024-04-01', 0, 100000, 1100000], ['2024-04-02', 50000, 0, 1050000]])
    expect(s.lines[1]).toMatchObject({ utr: 'KKBKH2409212345', counterpartyBrand: 'payu' })
  })

  it('reads Kotak Dr/Cr columns, one for the amount and one for the balance', async () => {
    const s = await parsed('kotak.csv', csv([
      ['Sl. No.', 'Date', 'Description', 'Chq / Ref number', 'Amount', 'Dr / Cr', 'Balance', 'Dr / Cr'],
      ['1', '01-04-2024', 'UPI/MEESHO/409112345678/Payment', 'UPI-409112345678', '1,000.00', 'CR', '11,000.00', 'CR'],
      ['2', '02-04-2024', 'PAYU PAYMENTS PVT LTD NEFT', 'NEFT-KKBKH2409212345', '500.00', 'DR', '10,500.00', 'CR'],
    ]))
    expect(money(s)).toEqual([['2024-04-01', 0, 100000, 1100000], ['2024-04-02', 50000, 0, 1050000]])
    expect(Object.keys(s.lines[0].raw)).toEqual(['Sl. No.', 'Date', 'Description', 'Chq / Ref number', 'Amount', 'Dr / Cr', 'Balance', 'Dr / Cr (2)'])
  })

  it('works out the side of unsigned amounts from the balance', async () => {
    const s = await parsed('x.csv', 'Date,Description,Amount,Balance\n01/04/2024,Opening,,1000.00\n02/04/2024,BY CASH DEPOSIT,500.00,1500.00\n03/04/2024,CHEQUE 123456 PAID,200.00,1300.00\n')
    expect(money(s)).toEqual([['2024-04-02', 0, 50000, 150000], ['2024-04-03', 20000, 0, 130000]])
    expect(s.warnings).toEqual([])
  })

  it('reads month-first dates when the file can only be month first', async () => {
    const s = await parsed('x.csv', 'Date,Description,Debit,Credit,Balance\n04/13/2024,BY CASH,,10.00,110.00\n04/15/2024,ATM WDL,5.00,,105.00\n')
    expect(s.lines.map(l => l.txnDate)).toEqual(['2024-04-13', '2024-04-15'])
  })

  it('reads UTF-16 text with a byte order mark', async () => {
    const text = '\ufeffDate\tDescription\tDebit\tCredit\tBalance\n02/04/2024\tBY CASH\t\t100.00\t1100.00\n'
    const bytes = new Uint8Array(text.length * 2)
    for (let i = 0; i < text.length; i++) { bytes[i * 2] = text.charCodeAt(i) & 0xff; bytes[i * 2 + 1] = text.charCodeAt(i) >> 8 }
    expect(money(await parsed('x.xls', bytes))).toEqual([['2024-04-02', 0, 10000, 110000]])
    expect(enc('x')).toHaveLength(1)
  })
})
