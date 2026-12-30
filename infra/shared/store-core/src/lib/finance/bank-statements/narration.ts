import { BANK_SEGMENT, brandOf } from './brands'
import { keep } from './cells'
import type { BankLineChannel, CounterpartyKind } from './types'

// What a narration says: the rail, the UTR / RRN, who the counterparty is and whether reconciliation knows them.
// Shapes differ by bank ("UPI/DR/<rrn>/<name>/<bank>/<vpa>/<note>" at SBI, "UPI-<name>-<vpa>-<ifsc>-<rrn>-<note>"
// at HDFC, "NEFT*<ifsc>*<utr>*<name>" at SBI…), so the parts are found by what they look like, not by position alone.

export interface Narration {
  channel: BankLineChannel
  utr: string | null
  counterparty: string | null
  counterpartyVpa: string | null
  counterpartyKind: CounterpartyKind
  counterpartyBrand: string | null
}

const UPI = /\bUPI\b|UPI[\/\-:]|[\/\-]UPI|\bUPIAR\b|\bUPIAB\b|\bUPIADJ\b|\bBHIM\b/
const IMPS = /\bIMPS\b|\bIMPS(?:AB|AR)\b|MMT\/IMPS|\bP2A\b/
const NEFT = /\bNEFT\b|NEFT[\/\-*_]|^NFT\// // Federal: "NFT/<name>/<ref>/<bank>"
const RTGS = /\bRTGS\b/
const NACH = /\bNACH\b|\bACH\b|\bECS\b|MANDATE|AUTOPAY|\bENACH\b|STANDING INSTRUCTION|\bSI-/
const CHARGES = /\bCHRG?S?\b|\bCHARGES?\b|\bCHGS?\b|\bFEES?\b|\bAMC\b|SMS ?ALERT|\b[CSI]GST\b|GST ON|MIN(?:IMUM)? ?(?:AVG ?)?BAL|NON[- ]?MAINT|PENAL|COMMISSION|SERVICE ?CHARGE|ANNUAL ?FEE|CHQ ?BOOK|INCIDENTAL|\bCHG\b|LEDGER FOLIO|DEBIT CARD (?:ANNUAL|ISSUANCE)|CASH HANDLING|SMS ?CHA?RGE?|ANN\.? ?FEE|CARD ?FEE|INOPERATIVE/
const INTEREST = /\bINT(?:EREST)?\.? ?(?:PD|PAID|CR|CREDIT|COLL|COLLECTED|DEBIT|DR|ON)\b|\bINTEREST\b|\bINT\.PD\b|SB ?INT\b|\bINT ?CAPITALI[SZ]|\bINT\.?:|\bINTT\b/
const TAX = /\bTDS\b|\bCBDT\b|\bCBIC\b|\bGSTN\b|\bCPIN\b|INCOME ?TAX|ADVANCE ?TAX|\bOLTAS\b|TAX ?PAYMENT|\bITD\b|GST ?(?:PAYMENT|PMT|CHALLAN)|E-?TAX\b|TIN-?NSDL|ITD ?REFUND|TAX ?REFUND|\b[A-Z]{5}\d{4}[A-Z]\b.{0,30}\bAY ?\d{4}/
// A GST mandate pays RBI's GST account (IFSC RBIS0GSTPMT); a line that starts with charges is a charge whatever rail it names.
const TAX_FIRST = /RBIS0GSTPMT|\bCPIN\b/
const CHARGES_FIRST = /^(?:CHARGES?|CHRGS?|CHGS?)\b/
const ATM = /\bATM\b|\bATW\b|\bNWD\b|\bEAW\b|CASH WITHDRAWAL|\bCWDR\b|\bATM WDL\b|\bNFS\b/
const CASH = /\bCASH\b|\bCSH\b|\bCDM\b|CASH DEP|^CS\// // TMB: "CS/<branch>/SELF"
const CHEQUE = /\bCHQ\b|\bCHEQUE\b|\bCLG\b|\bCLEARING\b|\bCTS\b|INWARD CLG|OUTWARD CLG|\bINW\b|\bOUTW\b/
const CARD = /\bPOS\b|\bPCD\b|DEBIT CARD|CREDIT CARD|\bECOM\b(?! ?EXP)|\bVPS\b|\bMPS\b|\bVIN\/|\bVSI\/|\bVISA\b|MASTERCARD|\bRUPAY\b|\bCARD\b/
const TRANSFER = /\bTRF\b|TRANSFER|\bTFR\b|\bFT\b|\bIFT\b|\bINB\b|\bINFT\b|\bMB\b|\bBIL\b|BILLPAY|\bTPT\b|\bSWEEP\b|\bOWN A\/C\b|\bMOBFT\b|\bMBK\b|\bMBANK\b/

const VPA = /[A-Z0-9][A-Z0-9._-]{1,63}@[A-Z][A-Z0-9.]{1,40}/i
const VPA_PART = /^([A-Z0-9][A-Z0-9._-]{0,63}@[A-Z][A-Z0-9.]{1,40})$/i
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/

function railOf(u: string): BankLineChannel | null {
  if (UPI.test(u)) return 'upi'
  if (IMPS.test(u)) return 'imps'
  if (RTGS.test(u)) return 'rtgs'
  if (NEFT.test(u)) return 'neft'
  if (NACH.test(u)) return 'nach'
  return null
}

export function channelOf(u: string): BankLineChannel {
  if (TAX_FIRST.test(u)) return 'tax'
  if (CHARGES_FIRST.test(u)) return 'charges'
  const rail = railOf(u)
  // A rail with a reference or a VPA is a payment, even when its note says "fees" or "charges".
  if (rail && (/\d{10,}|[A-Z]{4}[A-Z0-9]?\d{8,}/.test(u) || VPA.test(u))) return rail
  if (CHARGES.test(u)) return 'charges'
  if (INTEREST.test(u)) return 'interest'
  if (TAX.test(u)) return 'tax'
  if (rail) return rail
  if (ATM.test(u)) return 'atm'
  if (CHEQUE.test(u)) return 'cheque'
  if (CASH.test(u)) return 'cash'
  if (CARD.test(u)) return 'card'
  if (TRANSFER.test(u)) return 'transfer'
  return 'other'
}

const tokensOf = (u: string) => u.split(/[^A-Z0-9]+/).filter(Boolean)

// UTR (16-char NEFT, 22-char RTGS, bank-prefixed), else a 12-digit UPI/IMPS RRN, else a long numeric reference.
export function utrOf(u: string, channel: BankLineChannel): string | null {
  const tokens = tokensOf(u)
  if (channel !== 'upi' && channel !== 'imps') {
    for (const t of tokens) {
      if (t.length < 12 || t.length > 22 || IFSC.test(t)) continue
      if (/^[A-Z]{4}[A-Z0-9]?\d{7,17}$/.test(t) || /^[A-Z]{2,6}\d{2}[A-Z0-9]?\d{7,}$/.test(t) || /^[NR]\d{11,21}$/.test(t)) return t
    }
  }
  const rrn = tokens.find(t => /^\d{12}$/.test(t))
  if (rrn && channel !== 'cheque') return rrn
  if (channel === 'neft' || channel === 'rtgs' || channel === 'imps' || channel === 'upi' || channel === 'nach') {
    const long = tokens.find(t => /^\d{12,22}$/.test(t) && !/^0+$/.test(t))
    if (long) return long
  }
  return null
}

// The ref column: "0000409112345678" (a zero-padded RRN), "NEFT-KKBKH2409212345", a bare UTR.
function utrFromReference(ref: string | null | undefined, channel: BankLineChannel): string | null {
  if (!ref || channel === 'cheque' || channel === 'cash' || channel === 'atm') return null
  // SBI's ref column holds "TRANSFER TO <account>": an account number, not a UTR.
  if (/\bTRANSFER\b|\bTRF\b|\bA\/C\b/i.test(ref)) return null
  for (const r of tokensOf(ref.toUpperCase())) {
    if (/^0+$/.test(r) || IFSC.test(r)) continue
    const padded = /^0+(\d{12})$/.exec(r)
    if (padded && (channel === 'upi' || channel === 'imps')) return padded[1]
    if (/^\d{12,22}$/.test(r) || /^[A-Z]{4}[A-Z0-9]?\d{7,17}$/.test(r) || /^[NR]\d{11,21}$/.test(r)) return r
  }
  return null
}

// VPAs sit between separators; in dash-separated narrations (HDFC "UPI-<name>-<vpa>-…") the dash is one too.
function vpaOf(description: string): string | null {
  const dashes = (description.match(/-/g) ?? []).length
  const slashes = (description.match(/\//g) ?? []).length
  for (const part of description.split(dashes > slashes ? /[\s\/|*:,;]+|-/ : /[\s\/|*:,;]+/)) {
    const m = VPA_PART.exec(part.replace(/[.,;]+$/, ''))
    if (m && !/\.(?:com|in|net|org|co|co\.in)$/i.test(m[1])) return m[1].toLowerCase()
  }
  return null
}

// Words of a rail, a mode or a filler note; a segment made only of these is not a name.
const KEYWORDS = new Set([
  'UPI', 'NEFT', 'IMPS', 'RTGS', 'CR', 'DR', 'P2A', 'P2M', 'P2P', 'MMT', 'INB', 'MB', 'IB', 'BIL', 'INFT', 'NACH', 'ACH', 'ECS', 'UPIAR',
  'UPIAB', 'TRANSFER', 'TRF', 'TFR', 'FT', 'IFT', 'TPT', 'TO', 'BY', 'FROM', 'REV', 'REVERSAL', 'RETURN', 'RTN', 'NA', 'N', 'A', 'NULL',
  'NONE', 'NO', 'REMARKS', 'REMARK', 'PAYMENT', 'PAY', 'PAID', 'SENT', 'RECEIVED', 'PHONE', 'PH', 'INTENT', 'COLLECT', 'OTHERS', 'OTHER',
  'OK', 'NETBANK', 'NETBANKING', 'MOBILE', 'INTERNET', 'BANKING', 'FUND', 'SELF', 'CHQ', 'CHEQUE', 'CLG', 'CTS', 'CLEARING', 'DEP',
  'DEPOSIT', 'WDL', 'CASH', 'ONLINE', 'BULK', 'INWARD', 'OUTWARD', 'ATM', 'POS', 'TXN', 'TRANSACTION', 'REF', 'MUM', 'VIA',
  'FOR', 'THE', 'AND', 'SETTLEMENT', 'CREDIT', 'DEBIT', 'IN', 'OUT', 'IMPSAB', 'IMPSAR', 'UPIADJ', 'ONL', 'MOBFT', 'MBK', 'MBANK',
])

const PREFIX = /^(?:BY|TO)\s+(?:TRANSFER|TRF|CLG|CLEARING)\s*[-:]?\s*/

const segmentsOf = (u: string) => u.replace(PREFIX, '').split(/[\/*|:#]|\s+-\s+|-/).map(s => s.replace(/\s+/g, ' ').trim())

// Rail words never belong to a name, wherever they sit; other keywords only pad its ends.
const RAIL_WORDS = new Set(['UPI', 'NEFT', 'NFT', 'IMPS', 'RTGS', 'NACH', 'ECS', 'P2A', 'P2M', 'P2P', 'P2V', 'MMT', 'UPIAR', 'UPIAB', 'IMPSAB', 'IMPSAR'])
// Whole notes a payer app writes in place of a remark.
const FILLER = /^(?:PAYMENT FROM PH(?:ONE ?(?:PE)?)?|SENT USING .*|PAID VIA .*|PAY(?:MENT)? TO .*|COLLECT REQUEST.*|NO REMARKS?|UPI (?:PAYMENT|TRANSFER|INTENT)|MOBILE TRANSFER)$/

const refWord = (w: string) =>
  /\d{6,}/.test(w) || IFSC.test(w) || /^[A-Z]{4}[A-Z0-9]?\d{7,}$/.test(w) || /X{3,}\d/.test(w) || /^\d+$/.test(w)

function stripKeywords(seg: string): string {
  // TMB's "Trby<name>" (transfer by) glues the mode to the name.
  const words = seg.replace(/^TR(?:BY|TO)(?=[A-Z]{3})/, '').split(/[ ,.]+/).filter(w => w && !RAIL_WORDS.has(w) && !refWord(w))
  const pad = (w: string) => KEYWORDS.has(w) || BANK_SEGMENT.test(w)
  while (words.length && pad(words[0])) words.shift()
  while (words.length && pad(words[words.length - 1])) words.pop()
  return words.join(' ')
}

// Narration segments that could be a name: not a rail word, reference, IFSC, VPA, masked account, bank or filler.
function nameSegments(segs: string[]): { seg: string; at: number }[] {
  const out: { seg: string; at: number }[] = []
  segs.forEach((raw, at) => {
    if (!raw || raw.includes('@') || IFSC.test(raw) || BANK_SEGMENT.test(raw) || FILLER.test(raw)) return
    const seg = stripKeywords(raw)
    const letters = (seg.match(/[A-Z]/g) ?? []).length
    const digits = (seg.match(/\d/g) ?? []).length
    if (letters < 3 || digits > letters || /X{3,}\d/.test(seg) || BANK_SEGMENT.test(seg)) return
    out.push({ seg, at })
  })
  return out
}

function counterpartyOf(segs: string[], u: string, utr: string | null, channel: BankLineChannel): string | null {
  if (channel === 'charges' || channel === 'interest' || channel === 'atm' || channel === 'cash' || channel === 'tax') return null
  const names = nameSegments(segs)
  if (!names.length) return null
  let pick = names[0]
  // HDFC's "UPI-<name>-<vpa>-<ifsc>-<rrn>" puts the name first.
  if (!(channel === 'upi' && /^UPI-/.test(u))) {
    const ifscAt = segs.findIndex(s => IFSC.test(s))
    const refAt = utr ? segs.findIndex(s => s.replace(/\s/g, '').includes(utr)) : -1
    // "NEFT CR-<ifsc>-<name>-…" (HDFC), "NEFT*<ifsc>*<utr>*<name>" (SBI), "UPI/DR/<rrn>/<name>/…" (SBI, Axis).
    const afterIfsc = ifscAt >= 0 ? names.find(n => n.at > ifscAt) : undefined
    const afterRef = refAt >= 0 ? names.find(n => n.at > refAt) : undefined
    pick = afterIfsc ?? afterRef ?? names[0]
  }
  return keep(pick.seg.replace(/[.,;]+$/, ''), 80) || null
}

export function parseNarration(
  description: string,
  opts: { reference?: string | null; compact?: string } = {},
): Narration {
  // Underscores stand for spaces in some banks' narrations ("SMS_CHARGE_FOR_OCT20", IDBI).
  const u = description.toUpperCase().replace(/_/g, ' ').slice(0, 600)
  const ref = (opts.reference ?? '').trim()
  let channel = channelOf(u)
  // A plain narration with a cheque number in its own column is a cheque ("<NAME>" + CHQ.NO. at TMB branches).
  if (channel === 'other' && ref.length <= 10 && /^0*[1-9]\d*$/.test(ref)) channel = 'cheque'
  let utr = utrOf(u, channel)
  if (!utr && opts.compact) utr = utrOf(opts.compact.toUpperCase().slice(0, 600), channel)
  if (!utr) utr = utrFromReference(opts.reference, channel)
  const vpa = vpaOf(description.slice(0, 600))
  const segs = segmentsOf(u)
  const counterparty = counterpartyOf(segs, u, utr, channel)
  const brandText = [counterparty ?? '', nameSegments(segs).map(n => n.seg).join(' ')].join(' ')
  // A brand broken over two printed lines ("SHIP" / "ROCKET") reads whole in the compact form.
  const brand = brandOf(brandText)
    ?? (opts.compact ? brandOf(nameSegments(segmentsOf(opts.compact.toUpperCase().slice(0, 600))).map(n => n.seg).join(' ')) : null)
    ?? (channel === 'tax' ? brandOf(u, 'tax_authority') : null)
  const kind: CounterpartyKind = brand?.kind
    ?? (channel === 'charges' || channel === 'interest' ? 'bank' : channel === 'tax' ? 'tax_authority' : counterparty ? 'person_or_business' : 'unknown')
  return { channel, utr, counterparty, counterpartyVpa: vpa ? keep(vpa, 120) : null, counterpartyKind: kind, counterpartyBrand: brand?.code ?? null }
}
