import { describe, it, expect } from 'vitest'
import { isAba, isBic, isBsb, isClabe, isIban, isSepaIban, isSortCode, isUkAccount, payeeErrors, payeeHints, paynowTarget, pixKey, promptpayTarget } from '@/lib/payments/manual-methods/payee-checks'
import { methodProblem, type ManualMethod } from '@/lib/payments/manual-methods/catalog'

const method = (over: Partial<ManualMethod>): ManualMethod => ({
  id: 'm1', type: 'sepa', name: 'Pay', payee: {}, link: '', qrUrl: '', instructions: '', requireReference: false, requireScreenshot: false, enabled: true, ...over,
})

describe('IBAN', () => {
  it('takes the published examples, with or without spaces and in any case', () => {
    for (const v of ['DE89 3704 0044 0532 0130 00', 'gb82west12345698765432', 'FR14 2004 1010 0505 0001 3M02 606', 'BE68539007547034', 'NO9386011117947']) expect(isIban(v)).toBe(true)
  })
  it("refuses a wrong check, a wrong length for the country and an unknown country", () => {
    expect(isIban('DE89370400440532013001')).toBe(false)
    expect(isIban('DE8937040044053201300')).toBe(false)
    expect(isIban('ZZ89370400440532013000')).toBe(false)
  })
  it('asks a SEPA method for a SEPA country', () => {
    expect(isSepaIban('DE89370400440532013000')).toBe(true)
    expect(isSepaIban('BR1800360305000010009795493C1')).toBe(false)
  })
})

describe('bank codes', () => {
  it('reads BIC, sort code, UK account number and BSB by their length', () => {
    expect(isBic('COBADEFFXXX')).toBe(true)
    expect(isBic('COBADEFF')).toBe(true)
    expect(isBic('COBADE')).toBe(false)
    expect(isSortCode('12-34-56')).toBe(true)
    expect(isSortCode('12345')).toBe(false)
    expect(isUkAccount('31926819')).toBe(true)
    expect(isUkAccount('12345')).toBe(false)
    expect(isBsb('062-000')).toBe(true)
    expect(isBsb('06200')).toBe(false)
  })
  it('checks the CLABE and ABA check digits', () => {
    expect(isClabe('032180000118359719')).toBe(true)
    expect(isClabe('002 010 07777777777 1')).toBe(true)
    expect(isClabe('032180000118359718')).toBe(false)
    expect(isAba('021000021')).toBe(true)
    expect(isAba('011000015')).toBe(true)
    expect(isAba('021000022')).toBe(false)
  })
})

describe('Pix keys', () => {
  it('names each kind and gives the key as the directory holds it', () => {
    expect(pixKey('529.982.247-25')).toEqual({ kind: 'cpf', key: '52998224725' })
    expect(pixKey('11.222.333/0001-81')).toEqual({ kind: 'cnpj', key: '11222333000181' })
    expect(pixKey('12.ABC.345/01DE-35')).toEqual({ kind: 'cnpj', key: '12ABC34501DE35' })
    expect(pixKey('Loja@Exemplo.com.br')).toEqual({ kind: 'email', key: 'loja@exemplo.com.br' })
    expect(pixKey('+55 (61) 91234-5678')).toEqual({ kind: 'phone', key: '+5561912345678' })
    expect(pixKey('123E4567-E12B-12D1-A456-426655440000')).toEqual({ kind: 'evp', key: '123e4567-e12b-12d1-a456-426655440000' })
  })
  it('refuses a CPF with a wrong check digit and a phone without +55', () => {
    expect(pixKey('52998224726')).toBeNull()
    expect(pixKey('61912345678')).toBeNull()
  })
})

describe('PromptPay and PayNow targets', () => {
  it('turns a Thai mobile number into 0066 and nine digits, and checks an ID', () => {
    expect(promptpayTarget('081-234-5678')).toEqual({ tag: '01', value: '0066812345678' })
    expect(promptpayTarget('+66812345678')).toEqual({ tag: '01', value: '0066812345678' })
    expect(promptpayTarget('1101700230708')).toEqual({ tag: '02', value: '1101700230708' })
    expect(promptpayTarget('1101700230709')).toBeNull()
    expect(promptpayTarget('123456789012345')).toEqual({ tag: '03', value: '123456789012345' })
  })
  it('reads a Singapore mobile number or a UEN', () => {
    expect(paynowTarget('9123 4567')).toEqual({ type: '0', value: '+6591234567' })
    expect(paynowTarget('201403121w')).toEqual({ type: '2', value: '201403121W' })
    expect(paynowTarget('T08LL0001A')).toEqual({ type: '2', value: 'T08LL0001A' })
    expect(paynowTarget('1234')).toBeNull()
  })
})

describe('what a method may be', () => {
  it('keeps a newer type with a wrong value off, naming the field', () => {
    const m = method({ payee: { holder: 'Shop GmbH', account: 'DE89370400440532013001', swift: 'COBADEFF' } })
    expect(payeeErrors(m)).toEqual({ account: 'sepaIban' })
    expect(methodProblem(m)).toBe('details')
    expect(methodProblem(method({ payee: { holder: 'Shop GmbH', account: 'DE89370400440532013000' } }))).toBeNull()
    expect(methodProblem(method({ type: 'spei', payee: { holder: 'Tienda', account: '032180000118359718' } }))).toBe('details')
  })
  it('never refuses a classic method for its values: a doubtful one is only a hint', () => {
    const bank = method({ type: 'intl_bank', payee: { holder: 'Shop LLC', account: 'DE89370400440532013001', routing: '021000022' } })
    expect(payeeErrors(bank)).toEqual({})
    expect(methodProblem(bank)).toBeNull()
    expect(payeeHints(bank, 'US')).toEqual({ account: 'iban', routing: 'aba' })
    expect(payeeHints(method({ type: 'intl_bank', payee: { holder: 'Shop', account: '12345678', routing: '021000021' } }), 'US')).toEqual({})
    expect(payeeHints(method({ type: 'pix', payee: { account: '61912345678' } }), 'BR')).toEqual({ account: 'pix' })
    expect(payeeHints(method({ type: 'paypal', payee: { account: 'x' } }), 'US')).toEqual({})
  })
})
