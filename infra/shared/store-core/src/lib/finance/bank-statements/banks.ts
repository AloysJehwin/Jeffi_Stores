import type { StatementFileKind, SupportedBank } from './types'

// Banks as data: how each one names itself, its IFSC and SWIFT prefixes, and the header rows of its exports.
// Header labels are written as normLabel() leaves them. infra/docs/BANK_STATEMENT_FORMATS.md has the sources.
// verified: the header row was seen in a real published statement, or in a parser built from real ones.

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
  fileKinds: StatementFileKind[] // what the bank's channels export (Tally's import list, bank help pages)
  confidence: 'verified' | 'inferred'
  formats: FormatSig[]
}

const EXCEL: StatementFileKind[] = ['pdf', 'xls', 'xlsx']
const EXCEL_CSV: StatementFileKind[] = ['pdf', 'xls', 'xlsx', 'csv']
const sig = (id: string, ...labels: string[]): FormatSig => ({ id, labels })

export const BANKS: BankPreset[] = [
  {
    code: 'tmb', name: 'Tamilnad Mercantile Bank', ifsc: ['TMBL'], bic: ['TMBL'],
    names: /tamilnad mercantile bank|tamil nadu mercantile bank|\btmb\b/i, fileKinds: EXCEL_CSV, confidence: 'verified',
    formats: [
      sig('tmb-branch', 'tran date', 'value date', 'particulars', 'chq no', 'withdrawals', 'deposits', 'balance'),
      sig('tmb-branch', 'date', 'particulars', 'chq no', 'withdrawals', 'deposits', 'balance'),
      sig('tmb-estatement', 'date', 'particulars', 'withdrawals', 'deposits', 'balance'),
    ],
  },
  {
    code: 'sbi', name: 'State Bank of India', ifsc: ['SBIN'], bic: ['SBIN'],
    names: /state bank of india|\bsbi\b/i, fileKinds: ['pdf', 'xls', 'csv', 'mt940'], confidence: 'verified',
    formats: [
      sig('sbi-netbanking', 'txn date', 'value date', 'description', 'ref no/cheque no', 'debit', 'credit', 'balance'),
      sig('sbi-yono', 'date', 'transaction reference', 'ref no/chq no', 'credit', 'debit', 'balance'),
      sig('sbi-branch', 'post date', 'value date', 'details', 'chq no', 'debit', 'credit', 'balance'),
      sig('sbi-mobile', 'date', 'details', 'ref no/cheque no', 'debit', 'credit', 'balance'),
      sig('sbi-mobile', 'txn date', 'value date', 'description', 'ref/cheque no', 'debit', 'credit', 'balance'),
      sig('sbi-quick', 'txn date', 'value date', 'description', 'debit', 'credit', 'balance'),
    ],
  },
  {
    code: 'hdfc', name: 'HDFC Bank', ifsc: ['HDFC'], bic: ['HDFC'],
    names: /hdfc bank/i, fileKinds: ['pdf', 'xls', 'xlsx', 'csv', 'txt', 'mt940'], confidence: 'verified',
    formats: [
      sig('hdfc-netbanking', 'date', 'narration', 'chq/ref no', 'value dt', 'withdrawal amt', 'deposit amt', 'closing balance'),
      sig('hdfc-delimited', 'date', 'narration', 'value dat', 'debit amount', 'credit amount', 'chq/ref number', 'closing balance'),
      sig('hdfc-estatement', 'date', 'narration', 'chq/ref no', 'value date', 'withdrawal amount', 'deposit amount', 'closing balance'),
      sig('hdfc-combined', 'txn date', 'narration', 'withdrawals', 'deposits', 'closing balance'),
    ],
  },
  {
    code: 'icici', name: 'ICICI Bank', ifsc: ['ICIC'], bic: ['ICIC'],
    names: /icici bank/i, fileKinds: ['pdf', 'xls', 'xlsx', 'csv', 'txt', 'mt940'], confidence: 'verified',
    formats: [
      sig('icici-netbanking', 'value date', 'transaction date', 'cheque number', 'transaction remarks', 'withdrawal amount', 'deposit amount', 'balance'),
      sig('icici-estatement', 'date', 'mode', 'particulars', 'deposits', 'withdrawals', 'balance'),
      sig('icici-corporate', 'tran id', 'value date', 'transaction date', 'transaction posted date', 'cheque no/ref no', 'transaction remarks', 'withdrawal (dr)', 'deposit (cr)', 'balance'),
      sig('icici-corporate', 'date', 'transaction id', 'value date', 'particulars', 'deposits', 'withdrawls', 'balance'),
      sig('icici-corporate', 'value date', 'transaction date', 'cheque number', 'transaction remarks', 'debit amount', 'credit amount', 'balance'),
      sig('icici-corporate', 'tran date', 'value date', 'particulars', 'location', 'chq no', 'withdrawals', 'deposits', 'balance'),
    ],
  },
  {
    code: 'axis', name: 'Axis Bank', ifsc: ['UTIB'], bic: ['AXIS'],
    names: /axis bank/i, fileKinds: EXCEL_CSV, confidence: 'verified',
    formats: [
      sig('axis-corporate', 'tran date', 'value date', 'transaction particulars', 'chq no', 'amount', 'dr/cr', 'balance', 'branch name'),
      sig('axis-retail', 'tran date', 'chq no', 'particulars', 'debit', 'credit', 'balance', 'init br'),
      sig('axis-retail', 'tran date', 'chq no', 'particulars', 'debit', 'credit', 'balance'),
      sig('axis-netbanking', 'tran date', 'chqno', 'particulars', 'dr', 'cr', 'bal'),
    ],
  },
  {
    code: 'kotak', name: 'Kotak Mahindra Bank', ifsc: ['KKBK'], bic: ['KKBK'],
    names: /kotak mahindra bank|\bkotak\b/i, fileKinds: ['pdf', 'xls', 'xlsx', 'csv', 'mt940'], confidence: 'verified',
    formats: [
      sig('kotak-excel', 'transaction date', 'value date', 'description', 'chq/ref number', 'debit', 'credit', 'balance', 'dr/cr'),
      sig('kotak-current', 'transaction date', 'value date', 'transaction details', 'chq/ref no', 'debit/credit', 'balance'),
      sig('kotak-pdf', 'date', 'narration', 'chq/ref no', 'withdrawal (dr)/deposit (cr)', 'balance'),
      sig('kotak-pdf', 'date', 'narration', 'chq/ref no', 'withdrawal (dr)', 'deposit(cr)', 'balance'),
      sig('kotak-portfolio', 'date', 'transaction details', 'cheque/reference', 'debit', 'credit', 'balance'),
    ],
  },
  {
    code: 'pnb', name: 'Punjab National Bank', ifsc: ['PUNB'], bic: ['PUNB'],
    names: /punjab national bank|\bpnb\b/i, fileKinds: EXCEL_CSV, confidence: 'verified',
    formats: [
      sig('pnb-netbanking', 'transaction date', 'cheque number', 'withdrawal', 'deposit', 'balance', 'narration'),
      sig('pnb-one', 'date', 'instrument id', 'amount', 'type', 'balance', 'remarks'),
      sig('pnb-branch', 'date', 'withdrawal', 'deposit', 'balance', 'alpha chq no', 'narration'),
    ],
  },
  {
    code: 'bob', name: 'Bank of Baroda', ifsc: ['BARB'], bic: ['BARB'],
    names: /bank of baroda/i, fileKinds: ['pdf', 'xls', 'xlsx', 'csv', 'txt'], confidence: 'verified',
    formats: [
      sig('bob-netbanking', 'serial no', 'transaction date', 'value date', 'description', 'cheque number', 'debit', 'credit', 'balance'),
      sig('bob-netbanking', 'date', 'narration', 'chq no', 'withdrawal (dr)', 'deposit (cr)', 'balance'),
      sig('bob-netbanking', 'date', 'narration', 'chq no', 'withdrawal(dr)', 'deposit(cr)', 'balance'),
      sig('bob-branch', 'date', 'particulars', 'chq no', 'withdrawals', 'deposits', 'balance'),
    ],
  },
  {
    code: 'canara', name: 'Canara Bank', ifsc: ['CNRB'], bic: ['CNRB'],
    names: /canara bank/i, fileKinds: EXCEL_CSV, confidence: 'verified',
    formats: [
      sig('canara-cbs', 'trans date', 'value date', 'branch', 'ref/chq no', 'description', 'withdraws', 'deposit', 'balance'),
      sig('canara-netbanking', 'date', 'particulars', 'deposits', 'withdrawals', 'balance'),
    ],
  },
  {
    code: 'union', name: 'Union Bank of India', ifsc: ['UBIN'], bic: ['UBIN'],
    names: /union bank of india/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [
      sig('union-netbanking', 'date', 'remarks', 'tran id', 'utr number', 'instr id', 'withdrawals', 'deposits', 'balance'),
      sig('union-vyom', 's no', 'date', 'transaction id', 'remarks', 'amount', 'balance'),
      sig('union-netbanking', 'tran id', 'tran date', 'remarks', 'amount', 'balance'),
    ],
  },
  {
    code: 'boi', name: 'Bank of India', ifsc: ['BKID'], bic: ['BKID'],
    names: /(?<!union |state |central )bank of india\b/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [
      sig('boi-mpassbook', 'transaction date', 'instrument id', 'narration', 'debit', 'credit', 'balance'),
      sig('boi-estatement', 'date', 'particulars', 'chq/vouch(er) no', 'withdrawal', 'deposit', 'balance'),
    ],
  },
  {
    code: 'indian', name: 'Indian Bank', ifsc: ['IDIB'], bic: ['IDIB'],
    names: /(?<!south )\bindian bank\b/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [sig('indian-pdf', 'transaction date', 'particulars', 'withdrawals', 'deposits', 'balance')],
  },
  {
    code: 'iob', name: 'Indian Overseas Bank', ifsc: ['IOBA'], bic: ['IOBA'],
    names: /indian overseas bank|\biob\b/i, fileKinds: EXCEL_CSV, confidence: 'verified',
    formats: [
      sig('iob-pdf', 'date', 'chq no', 'naration', 'cod', 'debit', 'credit', 'balance'),
      sig('iob-mpassbook', 'date (value date)', 'particulars', 'ref no/cheque no', 'transaction type', 'debit', 'credit', 'balance'),
    ],
  },
  {
    code: 'central', name: 'Central Bank of India', ifsc: ['CBIN'], bic: ['CBIN'],
    names: /central bank of india/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [sig('central-pdf', 'post date', 'value date', 'branch code', 'cheque number', 'account description', 'debit', 'credit', 'balance')],
  },
  {
    code: 'uco', name: 'UCO Bank', ifsc: ['UCBA'], bic: ['UCBA'],
    names: /\buco bank\b/i, fileKinds: EXCEL, confidence: 'inferred', formats: [],
  },
  {
    code: 'idbi', name: 'IDBI Bank', ifsc: ['IBKL'], bic: ['IBKL'],
    names: /\bidbi bank\b/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [
      sig('idbi-netbanking', 'srl', 'txn date', 'value date', 'description', 'cheque no', 'cr/dr', 'ccy', 'amount', 'balance'),
      sig('idbi-estatement', 's no', 'txn date', 'value date', 'description', 'cheque no', 'withdrawals (dr)', 'deposits (cr)', 'balance'),
    ],
  },
  {
    code: 'indusind', name: 'IndusInd Bank', ifsc: ['INDB'], bic: ['INDB'],
    names: /indusind bank/i, fileKinds: EXCEL_CSV, confidence: 'verified',
    formats: [
      sig('indusind-pdf', 'date', 'particulars', 'chq/ref no', 'withdrawl', 'deposit', 'balance'),
      sig('indusind-pdf', 'date', 'particulars', 'chq/ref no', 'withdrawal', 'deposit', 'balance'),
    ],
  },
  {
    code: 'yes', name: 'Yes Bank', ifsc: ['YESB'], bic: ['YESB'],
    names: /\byes bank\b/i, fileKinds: ['pdf', 'xls', 'xlsx', 'csv', 'txt', 'mt940'], confidence: 'verified',
    formats: [
      sig('yes-pdf', 'transaction date', 'value date', 'cheque no/reference no', 'description', 'withdrawals', 'deposits', 'running balance'),
      sig('yes-pdf', 'transaction date', 'value date', 'cheque no/reference no', 'description', 'withdrawals', 'deposits', 'balance'),
    ],
  },
  {
    code: 'idfc', name: 'IDFC First Bank', ifsc: ['IDFB'], bic: ['IDFB'],
    names: /idfc first bank|\bidfc bank\b/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [sig('idfc-pdf', 'transaction date', 'value date', 'particulars', 'cheque no', 'debit', 'credit', 'balance')],
  },
  {
    code: 'federal', name: 'Federal Bank', ifsc: ['FDRL'], bic: ['FDRL'],
    names: /\bfederal bank\b/i, fileKinds: ['pdf', 'xls', 'xlsx', 'mt940'], confidence: 'verified',
    formats: [
      sig('federal-pdf', 'date', 'value date', 'particulars', 'tran type', 'tran id', 'cheque details', 'withdrawals', 'deposits', 'balance', 'dr/cr'),
      sig('federal-pdf', 'date', 'value date', 'particulars', 'tran type', 'cheque details', 'withdrawals', 'deposits', 'balance'),
    ],
  },
  {
    code: 'sib', name: 'South Indian Bank', ifsc: ['SIBL'], bic: ['SOIN'],
    names: /south indian bank/i, fileKinds: ['pdf', 'xls', 'xlsx', 'txt'], confidence: 'verified',
    formats: [sig('sib-branch', 'date', 'particulars', 'chq no', 'withdrawals', 'deposits', 'balance')],
  },
  {
    code: 'kvb', name: 'Karur Vysya Bank', ifsc: ['KVBL'], bic: ['KVBL'],
    names: /karur vysya bank|\bkvb\b/i, fileKinds: ['pdf', 'xls', 'xlsx', 'csv', 'txt'], confidence: 'inferred',
    formats: [sig('kvb-csv', 'transaction date', 'cheque no', 'description', 'credit')],
  },
  {
    code: 'cub', name: 'City Union Bank', ifsc: ['CIUB'], bic: ['CIUB'],
    names: /city union bank/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [sig('cub-pdf', 'date', 'description', 'cheque no', 'debit', 'credit', 'balance')],
  },
  {
    code: 'rbl', name: 'RBL Bank', ifsc: ['RATN'], bic: ['RATN'],
    names: /\brbl bank\b|ratnakar bank/i, fileKinds: EXCEL, confidence: 'inferred', formats: [],
  },
  {
    code: 'au', name: 'AU Small Finance Bank', ifsc: ['AUBL'], bic: ['AUBL'],
    names: /\bau small finance bank\b|\bau bank\b/i, fileKinds: EXCEL_CSV, confidence: 'inferred', formats: [],
  },
  {
    code: 'equitas', name: 'Equitas Small Finance Bank', ifsc: ['ESFB'], bic: ['ESFB'],
    names: /equitas small finance bank|\bequitas\b/i, fileKinds: EXCEL, confidence: 'inferred', formats: [],
  },
  {
    code: 'dcb', name: 'DCB Bank', ifsc: ['DCBL'], bic: ['DCBL'],
    names: /\bdcb bank\b|development credit bank/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [sig('dcb-pdf', 'date', 'transaction details', 'cheque number', 'withdrawals', 'deposits', 'balance')],
  },
  {
    code: 'bandhan', name: 'Bandhan Bank', ifsc: ['BDBL'], bic: ['BDBL'],
    names: /bandhan bank/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [
      sig('bandhan-corporate', 's no', 'transaction date', 'value date', 'reference number', 'remarks', 'credit', 'debit', 'available balance'),
      sig('bandhan-estatement', 'transaction date', 'value date', 'description', 'amount', 'dr/cr', 'balance'),
      sig('bandhan-retail', 'date', 'description', 'debit/credit', 'amount', 'balance'),
      sig('bandhan-loan', 'txn date', 'description', 'debit', 'credit', 'value date', 'balance'),
    ],
  },
  {
    code: 'karnataka', name: 'Karnataka Bank', ifsc: ['KARB'], bic: ['KARB'],
    names: /\bkarnataka bank\b/i, fileKinds: EXCEL, confidence: 'verified',
    formats: [sig('karnataka-pdf', 'date', 'particulars', 'chq no', 'withdrawals', 'deposits', 'balance')],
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
