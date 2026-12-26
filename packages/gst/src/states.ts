// Indian GST state codes (2-digit codes for all states and union territories)
const STATE_CODES: Record<string, string> = {
  'jammu and kashmir': '01',
  'himachal pradesh': '02',
  punjab: '03',
  chandigarh: '04',
  uttarakhand: '05',
  haryana: '06',
  delhi: '07',
  rajasthan: '08',
  'uttar pradesh': '09',
  bihar: '10',
  sikkim: '11',
  'arunachal pradesh': '12',
  nagaland: '13',
  manipur: '14',
  mizoram: '15',
  tripura: '16',
  meghalaya: '17',
  assam: '18',
  'west bengal': '19',
  jharkhand: '20',
  odisha: '21',
  chhattisgarh: '22',
  'madhya pradesh': '23',
  gujarat: '24',
  'dadra and nagar haveli and daman and diu': '26',
  maharashtra: '27',
  'andhra pradesh': '37',
  karnataka: '29',
  goa: '30',
  lakshadweep: '31',
  kerala: '32',
  'tamil nadu': '33',
  puducherry: '34',
  'andaman and nicobar islands': '35',
  telangana: '36',
  ladakh: '38',
}

export function getStateCode(stateName: string): string {
  if (!stateName) return ''
  const normalized = stateName.toLowerCase().trim()
  return STATE_CODES[normalized] || ''
}

/** '33' → 'Tamil Nadu' (first two digits of a GSTIN). */
export function stateFromCode(code: string): string {
  const hit = Object.entries(STATE_CODES).find(([, c]) => c === code)
  return hit ? hit[0].replace(/\b\w/g, m => m.toUpperCase()) : ''
}

export function isInterState(buyerState: string, sellerStateCode: string): boolean {
  const buyerCode = getStateCode(buyerState)
  if (!buyerCode || !sellerStateCode) return false
  return buyerCode !== sellerStateCode
}

/** The state code a GSTIN starts with, '' when it names no state. */
export function gstinStateCode(gstin?: string | null): string {
  const code = (gstin || '').trim().slice(0, 2)
  return /^\d{2}$/.test(code) && stateFromCode(code) ? code : ''
}

export interface SupplyParties {
  /** Where the goods go: a state's name or its code. */
  shipTo?: string | null
  /** The buyer when it is not the consignee, with its GSTIN if it has one. */
  billTo?: { gstin?: string | null } | null
  /** The store's own state code. */
  store?: string | null
}

/** The state whose tax an Indian sale bears (IGST Act s.10(1)): a separate buyer's GSTIN state (b); else where the goods
 *  go (a, and (ca) with circular 209/3/2024 for a buyer without GSTIN); else, nothing recorded, the store's own state. */
export function supplyStateCode(p: SupplyParties): string {
  const ship = (p.shipTo || '').trim()
  return (p.billTo && gstinStateCode(p.billTo.gstin)) || (/^\d{2}$/.test(ship) ? ship : getStateCode(ship)) || p.store || ''
}

/** IGST rather than CGST + SGST, by supplyStateCode. False for a store without a state. */
export function isInterStateSupply(p: SupplyParties): boolean {
  return !!p.store && supplyStateCode(p) !== p.store
}

export interface QuotationParties {
  consignee_state?: string | null
  consignee_gstin?: string | null
  buyer_same?: boolean | null
  buyer_name?: string | null
  buyer_addr1?: string | null
  buyer_city?: string | null
  buyer_state?: string | null
  buyer_gstin?: string | null
}

/** A quotation's parties for supplyStateCode, as the invoice made from it records them: the buyer counts when "same as
 *  consignee" is off and anything is typed for it, with the GSTIN the invoice carries (its own, else the consignee's). */
export function quotationParties(q: QuotationParties): Pick<SupplyParties, 'shipTo' | 'billTo'> {
  const apart = q.buyer_same === false && !!(q.buyer_name || q.buyer_addr1 || q.buyer_city || q.buyer_state || q.buyer_gstin)
  return { shipTo: q.consignee_state, billTo: apart ? { gstin: q.buyer_gstin || q.consignee_gstin || null } : null }
}
