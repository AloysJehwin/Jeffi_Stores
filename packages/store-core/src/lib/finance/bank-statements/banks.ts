import type { StatementFileKind, SupportedBank } from './types'

// Banks as data: how each one names itself, its IFSC and SWIFT prefixes, and the header rows of its exports.
// Header labels are written as normLabel() leaves them. docs/BANK_STATEMENT_FORMATS.md has the sources.

export interface FormatSig {
  id: string // the format is `${id}-${fileKind}`
  labels: string[] // all must be in the header
}

export interface BankPreset {
  code: string
  name: string
  ifsc: string[]
  bic: string[] // first four letters of the SWIFT code, when not the IFSC prefix
  names: RegExp // how the bank prints its name above or below the table
  fileKinds: StatementFileKind[]
  confidence: 'verified' | 'inferred'
  formats: FormatSig[]
}

const RETAIL: StatementFileKind[] = ['pdf', 'xls', 'csv']
const CORPORATE: StatementFileKind[] = ['pdf', 'xls', 'xlsx', 'csv', 'txt', 'mt940']

export const BANKS: BankPreset[] = [
  {
    code: 'tmb', name: 'Tamilnad Mercantile Bank', ifsc: ['TMBL'], bic: ['TMBL'],
    names: /tamilnad mercantile bank|tamil nadu mercantile bank|\btmb\b/i, fileKinds: ['pdf', 'xls', 'xlsx', 'csv'],
    confidence: 'inferred', formats: [],
  },
  {
    code: 'sbi', name: 'State Bank of India', ifsc: ['SBIN'], bic: ['SBIN'],
    names: /state bank of india|\bsbi\b/i, fileKinds: ['pdf', 'xls', 'csv', 'mt940'], confidence: 'inferred',
    formats: [{ id: 'sbi-yono', labels: ['txn date', 'value date', 'description', 'ref no/cheque no', 'debit', 'credit', 'balance'] }],
  },
  {
    code: 'hdfc', name: 'HDFC Bank', ifsc: ['HDFC'], bic: ['HDFC'],
    names: /hdfc bank/i, fileKinds: [...CORPORATE], confidence: 'inferred',
    formats: [
      { id: 'hdfc-netbanking', labels: ['date', 'narration', 'chq/ref no', 'value dt', 'withdrawal amt', 'deposit amt', 'closing balance'] },
      { id: 'hdfc-delimited', labels: ['date', 'narration', 'value dat', 'debit amount', 'credit amount', 'chq/ref number', 'closing balance'] },
    ],
  },
  {
    code: 'icici', name: 'ICICI Bank', ifsc: ['ICIC'], bic: ['ICIC'],
    names: /icici bank/i, fileKinds: [...CORPORATE], confidence: 'inferred',
    formats: [
      { id: 'icici-netbanking', labels: ['value date', 'transaction date', 'cheque number', 'transaction remarks', 'withdrawal amount', 'deposit amount', 'balance'] },
      { id: 'icici-corporate', labels: ['value date', 'txn posted date', 'description', 'cr/dr', 'transaction amount', 'available balance'] },
    ],
  },
  {
    code: 'axis', name: 'Axis Bank', ifsc: ['UTIB'], bic: ['AXIS'],
    names: /axis bank/i, fileKinds: [...CORPORATE], confidence: 'inferred',
    formats: [{ id: 'axis-netbanking', labels: ['tran date', 'chqno', 'particulars', 'dr', 'cr', 'bal'] }],
  },
  {
    code: 'kotak', name: 'Kotak Mahindra Bank', ifsc: ['KKBK'], bic: ['KKBK'],
    names: /kotak mahindra bank|\bkotak\b/i, fileKinds: [...CORPORATE], confidence: 'inferred', formats: [],
  },
  {
    code: 'pnb', name: 'Punjab National Bank', ifsc: ['PUNB'], bic: ['PUNB'],
    names: /punjab national bank|\bpnb\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'bob', name: 'Bank of Baroda', ifsc: ['BARB'], bic: ['BARB'],
    names: /bank of baroda/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'canara', name: 'Canara Bank', ifsc: ['CNRB'], bic: ['CNRB'],
    names: /canara bank/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'union', name: 'Union Bank of India', ifsc: ['UBIN'], bic: ['UBIN'],
    names: /union bank of india/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'boi', name: 'Bank of India', ifsc: ['BKID'], bic: ['BKID'],
    names: /(?<!union |state |central )bank of india\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'indian', name: 'Indian Bank', ifsc: ['IDIB'], bic: ['IDIB'],
    names: /(?<!south )\bindian bank\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'iob', name: 'Indian Overseas Bank', ifsc: ['IOBA'], bic: ['IOBA'],
    names: /indian overseas bank|\biob\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'central', name: 'Central Bank of India', ifsc: ['CBIN'], bic: ['CBIN'],
    names: /central bank of india/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'uco', name: 'UCO Bank', ifsc: ['UCBA'], bic: ['UCBA'],
    names: /\buco bank\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'idbi', name: 'IDBI Bank', ifsc: ['IBKL'], bic: ['IBKL'],
    names: /\bidbi bank\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'indusind', name: 'IndusInd Bank', ifsc: ['INDB'], bic: ['INDB'],
    names: /indusind bank/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'yes', name: 'Yes Bank', ifsc: ['YESB'], bic: ['YESB'],
    names: /\byes bank\b/i, fileKinds: [...CORPORATE], confidence: 'inferred', formats: [],
  },
  {
    code: 'idfc', name: 'IDFC First Bank', ifsc: ['IDFB'], bic: ['IDFB'],
    names: /idfc first bank|\bidfc bank\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'federal', name: 'Federal Bank', ifsc: ['FDRL'], bic: ['FDRL'],
    names: /\bfederal bank\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'sib', name: 'South Indian Bank', ifsc: ['SIBL'], bic: ['SOIN'],
    names: /south indian bank/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'kvb', name: 'Karur Vysya Bank', ifsc: ['KVBL'], bic: ['KVBL'],
    names: /karur vysya bank|\bkvb\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'cub', name: 'City Union Bank', ifsc: ['CIUB'], bic: ['CIUB'],
    names: /city union bank/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'rbl', name: 'RBL Bank', ifsc: ['RATN'], bic: ['RATN'],
    names: /\brbl bank\b|ratnakar bank/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'au', name: 'AU Small Finance Bank', ifsc: ['AUBL'], bic: ['AUBL'],
    names: /\bau small finance bank\b|\bau bank\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'equitas', name: 'Equitas Small Finance Bank', ifsc: ['ESFB'], bic: ['ESFB'],
    names: /equitas small finance bank|\bequitas\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'dcb', name: 'DCB Bank', ifsc: ['DCBL'], bic: ['DCBL'],
    names: /\bdcb bank\b|development credit bank/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'bandhan', name: 'Bandhan Bank', ifsc: ['BDBL'], bic: ['BDBL'],
    names: /bandhan bank/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
  {
    code: 'karnataka', name: 'Karnataka Bank', ifsc: ['KARB'], bic: ['KARB'],
    names: /\bkarnataka bank\b/i, fileKinds: RETAIL, confidence: 'inferred', formats: [],
  },
]

export const GENERIC = { code: 'generic', name: 'Other bank' }

const ALL_KINDS: StatementFileKind[] = ['csv', 'xls', 'xlsx', 'pdf', 'txt', 'mt940', 'camt053', 'ofx']

export const bankByCode = (code: string | null | undefined): BankPreset | undefined =>
  code ? BANKS.find(b => b.code === code.toLowerCase().trim()) : undefined

export function listBanks(): SupportedBank[] {
  return [
    ...BANKS.map(b => ({ code: b.code, name: b.name, fileKinds: [...b.fileKinds], confidence: b.confidence })),
    { code: GENERIC.code, name: 'Other bank (CSV, Excel, PDF, MT940, CAMT.053 or OFX)', fileKinds: ALL_KINDS, confidence: 'inferred' },
  ]
}
