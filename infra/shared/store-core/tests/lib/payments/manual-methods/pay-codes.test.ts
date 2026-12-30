import { describe, it, expect } from 'vitest'
import { crc16, epcPayload, orderPayCode, payCodeKind, payReference, paynowPayload, pixPayload, promptpayPayload } from '@/lib/payments/manual-methods/pay-codes'

// Published codes. Pix: BCB, Manual de Padrões para Iniciação do Pix (static, no amount). PromptPay: the thcount
// example (mobile number, 100.00) and a thai-qr-payment demo. EPC: the English Wikipedia's sample (version 001).
const PIX_BCB = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D'
const PROMPTPAY_PUBLISHED = '00020101021229370016A000000677010111011300668123456785802TH53037645406100.006304BB8A'
const PROMPTPAY_DEMO = '00020101021229370016A000000677010111011300668123456785303764540550.005802TH5911Acme Coffee63048A44'
const EPC_SAMPLE = ['BCD', '001', '1', 'SCT', 'BPOTBEB1', 'Red Cross', 'BE72000000001616', 'EUR1', 'CHAR', '', 'Urgency fund', 'Sample EPC QR code'].join('\n')

// An EMV code read back: ID, two-digit length, value, in order.
function tlvs(s: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  for (let i = 0; i < s.length; ) {
    const len = Number(s.slice(i + 2, i + 4))
    if (!/^\d{2}$/.test(s.slice(i + 2, i + 4)) || i + 4 + len > s.length) throw new Error(`bad length at ${i}`)
    out.push([s.slice(i, i + 2), s.slice(i + 4, i + 4 + len)])
    i += 4 + len
  }
  return out
}

// Tag 00 first, tag 63 last and equal to the CRC of everything before its value.
function readEmv(code: string): Map<string, string> {
  const list = tlvs(code)
  expect(list[0][0]).toBe('00')
  expect(list[list.length - 1][0]).toBe('63')
  expect(crc16(code.slice(0, -4))).toBe(list[list.length - 1][1])
  return new Map(list)
}

describe('crc16', () => {
  it("gives CRC-16/CCITT-FALSE's check value and the published codes' CRCs", () => {
    expect(crc16('123456789')).toBe('29B1')
    for (const code of [PIX_BCB, PROMPTPAY_PUBLISHED, PROMPTPAY_DEMO]) expect(crc16(code.slice(0, -4))).toBe(code.slice(-4))
  })
})

describe('Pix', () => {
  it("makes the BCB manual's example byte for byte", () => {
    expect(pixPayload({ key: '123e4567-e12b-12d1-a456-426655440000', name: 'Fulano de Tal', city: 'BRASILIA' })).toBe(PIX_BCB)
  })

  it('carries the key, the amount, the payee and the order as txid', () => {
    const tags = readEmv(pixPayload({ key: 'Loja@Exemplo.com.br', name: 'Lojão São João Ltda', city: 'São Paulo', amount: 123.4, txid: 'JS-2026-0042' })!)
    expect(tlvs(tags.get('26')!)).toEqual([['00', 'br.gov.bcb.pix'], ['01', 'loja@exemplo.com.br']])
    expect(tags.get('53')).toBe('986')
    expect(tags.get('54')).toBe('123.40')
    expect(tags.get('58')).toBe('BR')
    expect(tags.get('59')).toBe('Lojao Sao Joao Ltda')
    expect(tags.get('60')).toBe('Sao Paulo')
    expect(tlvs(tags.get('62')!)).toEqual([['05', 'JS20260042']])
  })

  it('makes no code for a key that is none, without a city, or with nothing to pay', () => {
    expect(pixPayload({ key: '52998224726', name: 'Loja', city: 'Recife', amount: 10 })).toBeNull()
    expect(pixPayload({ key: '52998224725', name: 'Loja', city: '', amount: 10 })).toBeNull()
    expect(pixPayload({ key: '52998224725', name: 'Loja', city: 'Recife', amount: 0 })).toBeNull()
  })
})

describe('PromptPay', () => {
  it('makes the published code for the same mobile number and amount', () => {
    expect(promptpayPayload({ target: '081-234-5678', amount: 100 })).toBe(PROMPTPAY_PUBLISHED)
  })

  it('puts an ID under 02 and an e-wallet under 03', () => {
    expect(tlvs(readEmv(promptpayPayload({ target: '1101700230708', amount: 5 })!).get('29')!)[1]).toEqual(['02', '1101700230708'])
    expect(tlvs(readEmv(promptpayPayload({ target: '123456789012345', amount: 5 })!).get('29')!)[1]).toEqual(['03', '123456789012345'])
    expect(promptpayPayload({ target: '1234', amount: 5 })).toBeNull()
  })
})

describe('PayNow', () => {
  it('carries the proxy, the fixed amount, the name and the bill reference', () => {
    const code = paynowPayload({ target: '9123 4567', name: 'Shop Pte Ltd', amount: 12.5, reference: 'SO-1001' })!
    expect(code).toBe('00020101021226380009SG.PAYNOW010100211+659123456703010520400005303702540512.505802SG5912Shop Pte Ltd6009Singapore62110107SO-1001630417F9')
    const tags = readEmv(code)
    expect(tlvs(tags.get('26')!)).toEqual([['00', 'SG.PAYNOW'], ['01', '0'], ['02', '+6591234567'], ['03', '0']])
    expect(tags.get('54')).toBe('12.50')
    expect(tlvs(tags.get('62')!)).toEqual([['01', 'SO-1001']])
  })

  it('reads a UEN as proxy type 2', () => {
    expect(tlvs(readEmv(paynowPayload({ target: '201403121W', name: 'Shop', amount: 1 })!).get('26')!)[1]).toEqual(['01', '2'])
  })
})

describe('EPC', () => {
  it('names the bank, payee, IBAN, amount and text the published sample does', () => {
    const ours = epcPayload({ name: 'Red Cross', iban: 'BE72 0000 0000 1616', bic: 'BPOTBEB1', amount: 1, text: 'Urgency fund' })!.split('\n')
    const sample = EPC_SAMPLE.split('\n')
    expect(ours.slice(0, 4)).toEqual(['BCD', '002', '1', 'SCT'])
    for (const i of [4, 5, 6, 7, 10]) expect(ours[i]).toBe(sample[i])
    expect(ours).toHaveLength(11)
  })

  it('leaves the BIC out inside the EEA and makes no code outside it without one', () => {
    expect(epcPayload({ name: 'Shop\nGmbH', iban: 'DE89370400440532013000', amount: 49.9, text: 'SO-2026/0042 #3' })).toBe(
      ['BCD', '002', '1', 'SCT', '', 'Shop GmbH', 'DE89370400440532013000', 'EUR49.9', '', '', 'SO-2026/0042 3'].join('\n')
    )
    expect(epcPayload({ name: 'Shop AG', iban: 'CH9300762011623852957', amount: 10 })).toBeNull()
    expect(epcPayload({ name: 'Shop AG', iban: 'CH9300762011623852957', bic: 'UBSWCHZH80A', amount: 10 })).toBe(
      ['BCD', '002', '1', 'SCT', 'UBSWCHZH80A', 'Shop AG', 'CH9300762011623852957', 'EUR10'].join('\n')
    )
  })

  it('makes no code for a wrong IBAN or an amount out of range', () => {
    expect(epcPayload({ name: 'Shop', iban: 'DE89370400440532013001', amount: 10 })).toBeNull()
    expect(epcPayload({ name: 'Shop', iban: 'DE89370400440532013000', amount: 0 })).toBeNull()
    expect(epcPayload({ name: 'Shop', iban: 'DE89370400440532013000', amount: 1e12 })).toBeNull()
  })
})

describe('orderPayCode', () => {
  const store = { name: 'Loja Exemplo', city: 'Recife' }
  const sepa = { type: 'sepa' as const, payee: { holder: 'Shop GmbH', account: 'DE89370400440532013000' }, qrUrl: '' }

  it("makes a code only in the method's own currency and only when the owner put up no QR", () => {
    expect(orderPayCode(sepa, { number: 'SO-1', total: 10, currency: 'EUR' }, store)?.kind).toBe('epc')
    expect(orderPayCode(sepa, { number: 'SO-1', total: 10, currency: 'USD' }, store)).toBeNull()
    expect(orderPayCode({ ...sepa, qrUrl: 'https://cdn.example/qr.png' }, { number: 'SO-1', total: 10, currency: 'EUR' }, store)).toBeNull()
    expect(orderPayCode({ type: 'paypal', payee: { account: 'pay@shop.example' }, qrUrl: '' }, { number: 'SO-1', total: 10, currency: 'USD' }, store)).toBeNull()
    expect(payCodeKind('promptpay', 'thb ')).toBe('promptpay')
    expect(payCodeKind('pix', 'INR')).toBeNull()
  })

  it('names a Pix code after the store when the owner typed no holder, and makes none without its city', () => {
    const pix = { type: 'pix' as const, payee: { account: '529.982.247-25' }, qrUrl: '' }
    const code = orderPayCode(pix, { number: 'SO-7', total: 50, currency: 'BRL' }, store)!
    expect(readEmv(code.text).get('59')).toBe('Loja Exemplo')
    expect(orderPayCode(pix, { number: 'SO-7', total: 50, currency: 'BRL' }, { ...store, city: '' })).toBeNull()
  })
})

describe('payReference', () => {
  it("keeps each format's characters and cuts to its length", () => {
    expect(payReference('spei', 'SO-2026/0042')).toBe('SO20260042')
    expect(payReference('paynow', 'SO-2026/0042-ABCDEFGHIJKLMNOPQRSTUVWXYZ')).toBe('SO-20260042-ABCDEFGHIJKLM')
    expect(payReference('sepa', 'SO-2026/0042 #3')).toBe('SO-2026/0042 3')
    expect(payReference('paypal', 'SO-1')).toBeNull()
  })
})
