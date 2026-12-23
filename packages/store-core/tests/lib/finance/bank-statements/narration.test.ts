// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { brandOf } from '@/lib/finance/bank-statements/brands'
import { parseNarration } from '@/lib/finance/bank-statements/narration'

describe('parseNarration', () => {
  it.each([
    ['HDFC UPI', 'UPI-RAVI SHANKAR-ravi.s@okhdfcbank-HDFC0000123-409112345678-RENT',
      { channel: 'upi', utr: '409112345678', counterparty: 'RAVI SHANKAR', counterpartyVpa: 'ravi.s@okhdfcbank', counterpartyKind: 'person_or_business', counterpartyBrand: null }],
    ['HDFC NEFT credit', 'NEFT CR-HDFC0000001-RAZORPAY SOFTWARE PVT LTD-SAMPLE STORES-HDFCN52024040212345678',
      { channel: 'neft', utr: 'HDFCN52024040212345678', counterparty: 'RAZORPAY SOFTWARE PVT LTD', counterpartyKind: 'payment_gateway', counterpartyBrand: 'razorpay' }],
    ['HDFC IMPS', 'IMPS-409312345678-DELHIVERY LIMITED-ICIC-XXXXXXX1234-COD REMIT',
      { channel: 'imps', utr: '409312345678', counterparty: 'DELHIVERY LIMITED', counterpartyKind: 'courier_cod', counterpartyBrand: 'delhivery' }],
    ['SBI NEFT', 'BY TRANSFER-NEFT*HDFC0000001*N092241234567*AMAZON SELLER SERVICES--',
      { channel: 'neft', utr: 'N092241234567', counterparty: 'AMAZON SELLER SERVICES', counterpartyKind: 'marketplace', counterpartyBrand: 'amazon' }],
    ['SBI UPI', 'TO TRANSFER-UPI/DR/409212345678/SHIPROCKET/YESB/shiprocket@yesbank/Paym--',
      { channel: 'upi', utr: '409212345678', counterparty: 'SHIPROCKET', counterpartyVpa: 'shiprocket@yesbank', counterpartyKind: 'courier_cod', counterpartyBrand: 'shiprocket' }],
    ['Canara UPI', 'UPI/CR/409212345678/RAVI KUMAR/SBIN/ravi@oksbi/UPI',
      { channel: 'upi', utr: '409212345678', counterparty: 'RAVI KUMAR', counterpartyVpa: 'ravi@oksbi' }],
    ['TMB UPI with the PhonePe note', 'UPI/409212345678/RAVI KUMAR/TMBL/Payment from PhonePe',
      { channel: 'upi', utr: '409212345678', counterparty: 'RAVI KUMAR', counterpartyBrand: null }],
    ['TMB mBank transfer', 'MBank/0012345/TrbyRAVI KUMAR',
      { channel: 'transfer', counterparty: 'RAVI KUMAR' }],
    ['Kotak UPI', 'UPI/MEESHO/409112345678/Payment',
      { channel: 'upi', utr: '409112345678', counterparty: 'MEESHO', counterpartyKind: 'marketplace', counterpartyBrand: 'meesho' }],
    ['IMPS P2A', 'TO IMPS/P2A/409312345678/FRIEND',
      { channel: 'imps', utr: '409312345678', counterparty: 'FRIEND' }],
    ['RTGS', 'RTGS/UTIBR52024040200001234/FLIPKART INTERNET PRIVATE LIMITED',
      { channel: 'rtgs', utr: 'UTIBR52024040200001234', counterparty: 'FLIPKART INTERNET PRIVATE LIMITED', counterpartyBrand: 'flipkart' }],
    ['Ecom Express is a courier, not a card payment', 'NEFT-AXISCN0123456789-ECOM EXPRESS PRIVATE LIMITED-COD',
      { channel: 'neft', counterparty: 'ECOM EXPRESS PRIVATE LIMITED', counterpartyKind: 'courier_cod', counterpartyBrand: 'ecomexpress' }],
    ['IMPS by app', 'IMPSAB/409312345678/SAMPLE TRADERS',
      { channel: 'imps', utr: '409312345678', counterparty: 'SAMPLE TRADERS' }],
    ['Federal NEFT', 'NFT/SAMPLE TRADERS/FDRLH24094123456/HDFC BANK',
      { channel: 'neft', counterparty: 'SAMPLE TRADERS' }],
    ['ICICI ATM on another bank', 'NFS/CASH WDL/409112345678/SAMPLE ATM', { channel: 'atm' }],
    ['ICICI card', 'VIN/SAMPLE MART/202404021234/409312345678', { channel: 'card' }],
    ['TMB cash by self cheque', 'CS/TUTICORIN/SELF', { channel: 'cash' }],
  ] as const)('%s', (_name, description, want) => {
    expect(parseNarration(description)).toMatchObject(want)
  })

  it.each([
    ['GST CHALLAN CPIN 24043300012345', 'tax', 'gst'],
    ['NEFT/RBIS0GSTPMT/CPIN24043300012345/GST', 'tax', 'gst'],
    ['ACH/TDS/CBDT/2024', 'tax', 'tds'],
    ['ITDREFUND/ABCDE1234F/AY2024-25', 'tax', 'income_tax'],
    ['ADVANCE TAX CHALLAN 280', 'tax', 'income_tax'],
  ])('tags tax: %s', (description, channel, brand) => {
    expect(parseNarration(description)).toMatchObject({ channel, counterparty: null, counterpartyKind: 'tax_authority', counterpartyBrand: brand })
  })

  it.each([
    ['SMS_CHARGE_FOR_OCT20', 'charges'],
    ['CHARGES FOR :IMPS/409112345678', 'charges'],
    ['Chrgs for NEFT Pay', 'charges'],
    ['AnnFee/0012345/Jul24-25', 'charges'],
    ['SMS ALERT CHARGES', 'charges'],
    ['CREDIT INTEREST CAPITALISED', 'interest'],
    ['123456789012:Normal Int.Coll:01-04-2024 to 30-04-2024', 'interest'],
    ['ATM/CASH/S1ANMU12/XXXX1234', 'atm'],
    ['BY CASH', 'cash'],
    ['ACH D- TP CAPITAL FIRST-ABCD1234', 'nach'],
    ['BY CLG CHQ 000777 SAMPLE CO', 'cheque'],
    ['UPIADJ/409112345678/01-04-2024', 'upi'],
  ])('reads the channel of %s', (description, channel) => {
    expect(parseNarration(description).channel).toBe(channel)
  })

  it('names nobody on bank charges and interest', () => {
    expect(parseNarration('SMS ALERT CHARGES')).toMatchObject({ counterparty: null, counterpartyKind: 'bank' })
    expect(parseNarration('CREDIT INTEREST CAPITALISED')).toMatchObject({ counterparty: null, counterpartyKind: 'bank' })
  })

  it('takes the UTR from the reference column when the narration has none', () => {
    expect(parseNarration('PAYU PAYMENTS PVT LTD NEFT', { reference: 'NEFT-KKBKH2409212345' }).utr).toBe('KKBKH2409212345')
  })

  it('does not take an account number in the reference column as a UTR', () => {
    expect(parseNarration('BY TRANSFER-INB SAMPLE CO', { reference: 'TRANSFER FROM 3199999999999' }).utr).toBeNull()
  })

  it('reads a narration printed over several lines from its joined form', () => {
    const n = parseNarration('UPI/409212345678/RAVI KUMAR/TMBL /ravi@oksbi', { compact: 'UPI/409212345678/RAVI KUMAR/TMBL/ravi@oksbi' })
    expect(n).toMatchObject({ utr: '409212345678', counterparty: 'RAVI KUMAR', counterpartyVpa: 'ravi@oksbi' })
  })
})

describe('brandOf', () => {
  it.each([
    ['BIGFOOT RETAIL SOLUTIONS PVT LTD', 'shiprocket'],
    ['BUSYBEES LOGISTICS SOLUTIONS', 'xpressbees'],
    ['FASHNEAR TECHNOLOGIES PRIVATE LIMITED', 'meesho'],
    ['INFIBEAM AVENUES LIMITED', 'ccavenue'],
    ['ONE97 COMMUNICATIONS LIMITED', 'paytm'],
    ['PHONEPE PRIVATE LIMITED', 'phonepe'],
    ['BLUE DART EXPRESS LTD', 'bluedart'],
    ['RELIANCE RETAIL LIMITED', 'ajio'],
    ['EASEBUZZ PRIVATE LIMITED', 'easebuzz'],
  ])('%s is %s', (text, code) => {
    expect(brandOf(text)?.code).toBe(code)
  })

  it('does not take an app note for a gateway', () => {
    expect(brandOf('PAYMENT FROM PHONEPE')).toBeNull()
  })

  it('can be limited to one kind', () => {
    expect(brandOf('GST PAYMENT', 'tax_authority')?.code).toBe('gst')
    expect(brandOf('RAZORPAY SOFTWARE', 'tax_authority')).toBeNull()
  })
})
