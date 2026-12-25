// Payment QR codes for an order paid by hand: EPC (SEPA credit transfer), BR Code (Pix), and EMV merchant-presented
// codes for PromptPay and PayNow. Each carries the order's amount, and its number where the format has a reference.
// A value a format can't hold means no code at all, never a wrong one. Pure; the route draws the image.
import type { ManualMethodType, PublicManualMethod } from './catalog'
import { compactIban, EEA_COUNTRIES, isBic, isSepaIban, paynowTarget, pixKey, promptpayTarget } from './payee-checks'

export type PayCodeKind = 'epc' | 'pix' | 'promptpay' | 'paynow'

// Each code is made for orders in its own currency only.
const CODES: Partial<Record<ManualMethodType, { kind: PayCodeKind; currency: string }>> = {
  sepa: { kind: 'epc', currency: 'EUR' },
  pix: { kind: 'pix', currency: 'BRL' },
  promptpay: { kind: 'promptpay', currency: 'THB' },
  paynow: { kind: 'paynow', currency: 'SGD' },
}

/** The code an order in this currency gets for the type, or null. */
export const payCodeKind = (type: ManualMethodType, currency: string): PayCodeKind | null => {
  const c = CODES[type]
  return c && c.currency === currency.trim().toUpperCase() ? c.kind : null
}

/** CRC-16/CCITT-FALSE (polynomial 1021, start FFFF) as four upper-case hex digits: the check under tag 63. */
export function crc16(s: string): string {
  let crc = 0xffff
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

// ID, two-digit length, value. EMV values here are ASCII, so a character is a byte.
function tlv(id: string, value: string): string {
  if (!value || value.length > 99) throw new RangeError(`tag ${id}`)
  return `${id}${String(value.length).padStart(2, '0')}${value}`
}

// The fields in order, then tag 63 with the CRC of everything before it, its own ID and length included.
function emv(fields: Array<readonly [string, string] | false>): string | null {
  try {
    const body = `${fields.map(f => (f ? tlv(f[0], f[1]) : '')).join('')}6304`
    return body + crc16(body)
  } catch {
    return null
  }
}

// Marks dropped from letters, then anything outside printable ASCII; runs of spaces made one.
const ascii = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim()
const cut = (s: string, max: number) => s.slice(0, max).trim()

// Two decimals, as BRL, THB and SGD have; at most 13 characters.
function emvAmount(total: number): string | null {
  const cents = Math.round(total * 100)
  if (!Number.isFinite(cents) || cents < 1) return null
  const s = (cents / 100).toFixed(2)
  return s.length <= 13 ? s : null
}

// EUR then 0.01 to 999999999.99, without trailing zeros: EUR1, EUR12.3, EUR12.34.
function epcAmount(total: number): string | null {
  const cents = Math.round(total * 100)
  if (!Number.isFinite(cents) || cents < 1 || cents > 99_999_999_999) return null
  const rest = cents % 100
  return `EUR${Math.floor(cents / 100)}${rest ? `.${String(rest).padStart(2, '0').replace(/0$/, '')}` : ''}`
}

// The order number as each format's reference: its own characters only, cut to its length.
const REFERENCE: Partial<Record<ManualMethodType, { drop: RegExp; max: number }>> = {
  // SEPA's Latin set, in the remittance line of the EPC code (140).
  sepa: { drop: /[^A-Za-z0-9/?:().,'+ -]/g, max: 140 },
  // PayNow's bill reference (25).
  paynow: { drop: /[^A-Za-z0-9-]/g, max: 25 },
  // SPEI's concepto de pago (40).
  spei: { drop: /[^A-Za-z0-9 ]/g, max: 40 },
}

/** The order number as the type's format takes it as a reference; null for types without one. */
export function payReference(type: ManualMethodType, orderNumber: string): string | null {
  const rule = REFERENCE[type]
  if (!rule) return null
  return cut(orderNumber.replace(rule.drop, '').replace(/\s+/g, ' ').trim(), rule.max) || null
}

/**
 * EPC069-12 version 002 in UTF-8: BCD, 002, 1, SCT, BIC, name, IBAN, amount, purpose, structured reference, text.
 * Version 002 leaves the BIC out inside the EEA; elsewhere a code needs one. At most 331 bytes.
 */
export function epcPayload(i: { name: string; iban: string; bic?: string; amount: number; text?: string }): string | null {
  const iban = compactIban(i.iban)
  const bic = (i.bic ?? '').replace(/\s/g, '').toUpperCase()
  if (!isSepaIban(iban) || (bic && !isBic(bic)) || (!bic && !EEA_COUNTRIES.has(iban.slice(0, 2)))) return null
  // A line break inside a value would shift every line after it.
  const name = cut(i.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(), 70)
  const amount = epcAmount(i.amount)
  if (!name || !amount) return null
  const lines = ['BCD', '002', '1', 'SCT', bic, name, iban, amount, '', '', i.text ? payReference('sepa', i.text) ?? '' : '']
  while (lines[lines.length - 1] === '') lines.pop()
  const out = lines.join('\n')
  return new TextEncoder().encode(out).length <= 331 ? out : null
}

/** BR Code for Pix (BCB, Manual de Padrões para Iniciação do Pix): static, with the amount and the order as txid. */
export function pixPayload(i: { key: string; name: string; city: string; amount?: number; txid?: string }): string | null {
  const key = pixKey(i.key)?.key
  const name = cut(ascii(i.name), 25)
  const city = cut(ascii(i.city), 15)
  const amount = i.amount === undefined ? '' : emvAmount(i.amount)
  if (!key || /[^\x20-\x7E]/.test(key) || !name || !city || amount === null) return null
  const txid = (i.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***'
  return emv([
    ['00', '01'],
    ['26', tlv('00', 'br.gov.bcb.pix') + tlv('01', key)],
    ['52', '0000'],
    ['53', '986'],
    !!amount && ['54', amount],
    ['58', 'BR'],
    ['59', name],
    ['60', city],
    ['62', tlv('05', txid)],
  ])
}

/**
 * Thai QR Code for a PromptPay credit transfer (tag 29) with the amount: dynamic, as a code made for one payment is.
 * It carries no reference: the order's number stays on the page.
 */
export function promptpayPayload(i: { target: string; amount: number }): string | null {
  const t = promptpayTarget(i.target)
  const amount = emvAmount(i.amount)
  if (!t || !amount) return null
  return emv([
    ['00', '01'],
    ['01', '12'],
    ['29', tlv('00', 'A000000677010111') + tlv(t.tag, t.value)],
    ['58', 'TH'],
    ['53', '764'],
    ['54', amount],
  ])
}

/** SGQR for PayNow: the amount (not editable) and the order's number as the bill reference. */
export function paynowPayload(i: { target: string; name: string; amount: number; reference?: string }): string | null {
  const t = paynowTarget(i.target)
  const amount = emvAmount(i.amount)
  if (!t || !amount) return null
  const ref = i.reference ? payReference('paynow', i.reference) : null
  return emv([
    ['00', '01'],
    ['01', '12'],
    ['26', tlv('00', 'SG.PAYNOW') + tlv('01', t.type) + tlv('02', t.value) + tlv('03', '0')],
    ['52', '0000'],
    ['53', '702'],
    ['54', amount],
    ['58', 'SG'],
    ['59', cut(ascii(i.name), 25) || 'NA'],
    ['60', 'Singapore'],
    !!ref && ['62', tlv('01', ref)],
  ])
}

/**
 * The code for an order paid with the method, or null: none of ours when the owner put up a QR, when the order is in
 * another currency than the method's, or when a detail doesn't fit the format. The store gives the name and city a
 * Pix or PayNow code must carry when the owner typed no holder.
 */
export function orderPayCode(
  method: Pick<PublicManualMethod, 'type' | 'payee' | 'qrUrl'>,
  order: { number: string; total: number; currency: string },
  store: { name: string; city: string }
): { kind: PayCodeKind; text: string } | null {
  const kind = method.qrUrl ? null : payCodeKind(method.type, order.currency)
  if (!kind) return null
  const p = method.payee
  const account = p.account ?? ''
  const holder = p.holder?.trim() ?? ''
  const text =
    kind === 'epc'
      ? epcPayload({ name: holder, iban: account, bic: p.swift, amount: order.total, text: order.number })
      : kind === 'pix'
        ? pixPayload({ key: account, name: holder || store.name, city: store.city, amount: order.total, txid: order.number })
        : kind === 'promptpay'
          ? promptpayPayload({ target: account, amount: order.total })
          : paynowPayload({ target: account, name: holder || store.name, amount: order.total, reference: order.number })
  return text ? { kind, text } : null
}
