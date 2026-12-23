import type { CounterpartyKind } from './types'

// Counterparties reconciliation must recognise, by the names banks print for them (legal entity names included).
// Matched on the counterparty and the narration with VPAs and bank names taken out: "@paytm" or
// "PAYTM PAYMENTS BANK" is a customer's UPI handle or bank, not the Paytm gateway.
export interface Brand { code: string; kind: CounterpartyKind; pattern: RegExp }

export const BRANDS: Brand[] = [
  { code: 'razorpay', kind: 'payment_gateway', pattern: /RAZORPAY|\bRZP\b|RAZOR PAY/ },
  { code: 'cashfree', kind: 'payment_gateway', pattern: /CASHFREE|CASH FREE PAYMENTS|\bCFPL\b/ },
  { code: 'payu', kind: 'payment_gateway', pattern: /\bPAYU\b|PAYU ?PAYMENTS|PAYUBIZ|PAYU ?INDIA|PAYUMONEY/ },
  { code: 'paytm', kind: 'payment_gateway', pattern: /ONE ?97 ?COMMUNICATIONS?|PAYTM PAYMENTS? SERVICES|\bPPSL\b|PAYTM PAYOUTS?|PAYTM ?PG\b|PAYTM MERCHANT SETTLEMENT/ },
  { code: 'phonepe', kind: 'payment_gateway', pattern: /PHONEPE (?:PRIVATE|PVT|LTD|LIMITED|PAYMENT GATEWAY|PG\b|SETTLEMENT|MERCHANT)|PHONEPE ?PG\b/ },
  { code: 'ccavenue', kind: 'payment_gateway', pattern: /CC ?AVENUE|INFIBEAM|AVENUES INDIA/ },
  { code: 'stripe', kind: 'payment_gateway', pattern: /\bSTRIPE\b/ },
  { code: 'billdesk', kind: 'payment_gateway', pattern: /BILLDESK|INDIAIDEAS/ },
  { code: 'easebuzz', kind: 'payment_gateway', pattern: /EASEBUZZ/ },
  { code: 'delhivery', kind: 'courier_cod', pattern: /DELHIVERY/ },
  { code: 'shiprocket', kind: 'courier_cod', pattern: /SHIPROCKET|SHIP ROCKET|BIGFOOT RETAIL/ },
  { code: 'ecomexpress', kind: 'courier_cod', pattern: /ECOM ?EXPRESS/ },
  { code: 'xpressbees', kind: 'courier_cod', pattern: /XPRESS ?BEES|BUSYBEES LOGISTICS/ },
  { code: 'bluedart', kind: 'courier_cod', pattern: /BLUE ?DART/ },
  { code: 'dtdc', kind: 'courier_cod', pattern: /\bDTDC\b/ },
  { code: 'shadowfax', kind: 'courier_cod', pattern: /SHADOWFAX/ },
  { code: 'ekart', kind: 'courier_cod', pattern: /\bEKART\b|INSTAKART/ },
  { code: 'amazon', kind: 'marketplace', pattern: /AMAZON ?SELLER|\bASSPL\b|AMAZON SELLER SERVICES/ },
  { code: 'flipkart', kind: 'marketplace', pattern: /FLIPKART/ },
  { code: 'meesho', kind: 'marketplace', pattern: /MEESHO|FASHNEAR/ },
  { code: 'myntra', kind: 'marketplace', pattern: /MYNTRA/ },
  { code: 'ajio', kind: 'marketplace', pattern: /\bAJIO\b|RELIANCE RETAIL/ },
  { code: 'gst', kind: 'tax_authority', pattern: /\bGSTN?\b.{0,30}\b(?:CPIN|CIN|CHALLAN|PAYMENT|PMT|DEPOSIT)\b|\bCPIN\b|\bGSTN\b|\bCBIC\b|GOODS AND SERVICES TAX|\bGST ?PAYMENT\b|\bGST ?TAX\b|RBIS0GSTPMT/ },
  { code: 'tds', kind: 'tax_authority', pattern: /\bTDS\b|\bCBDT\b|TIN-?NSDL|\bPROTEAN\b|\bTCS\b(?= ?(?:PAYMENT|CHALLAN|DEPOSIT))/ },
  { code: 'income_tax', kind: 'tax_authority', pattern: /INCOME ?TAX|ADVANCE ?TAX|SELF ?ASSESSMENT|\bOLTAS\b|\bITD ?REF|\bITDTAX\b|\bITD\b|\bCPC ?REFUND|TAX ?REFUND|\bAY ?20\d{2}-?\d{2}\b/ },
]

// A narration segment that names a bank (the payer's or payee's), not the counterparty. Tested per segment.
export const BANK_SEGMENT = /\bBANK\b|\bBK\b|SMALL FINANCE|^(?:HDFC|ICICI|ICIC|SBI|SBIN|AXIS|UTIB|KOTAK|KKBK|YESB|YES|PYTM|AIRP|FINO|IDFB|IDFC|INDB|FDRL|CNRB|BARB|BOB|PUNB|PNB|UBIN|IDIB|IOBA|IOB|UCBA|UCO|CBIN|IBKL|IDBI|RATN|RBL|AUBL|ESFB|DCBL|BDBL|KARB|KVBL|KVB|CIUB|CUB|SIBL|TMBL|TMB|JIOP|NSPB|BKID|BOI)$/

export function brandOf(text: string, only?: CounterpartyKind): { code: string; kind: CounterpartyKind } | null {
  for (const b of BRANDS) if ((!only || b.kind === only) && b.pattern.test(text)) return { code: b.code, kind: b.kind }
  return null
}
