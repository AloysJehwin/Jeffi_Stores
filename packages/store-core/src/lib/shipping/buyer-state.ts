import { getStateCode, gstinStateCode, isInterStateSupply, orderBillTo, separateBilling, supplyStateCode } from '@jeffi/gst'
import { stateFromPincode } from './india-pincode-state'

/** The two-digit GST code of the buyer's state, by its name, else by the PIN ("Jammu & Kashmir", "Tamilnadu"); '' when
 *  neither says. */
export const buyerStateCode = (address: { state?: string | null; postal_code?: string | null }): string =>
  getStateCode(address.state ?? '') || getStateCode(stateFromPincode(address.postal_code) ?? '')

/** Whether an order's GST is IGST, by the place of supply that its invoice, GSTR-1 and e-invoice name. `order` as for
 *  orderSupplyParties; the checkouts pass the delivery address alone, as they bill there too. */
export const isInterStateOrder = (order: Record<string, any>, store: string): boolean =>
  isInterStateSupply({ shipTo: buyerStateCode(order), billTo: orderBillTo(order), store })

export interface SupplyParty {
  name: string
  line1: string
  city: string
  postalCode: string
  stateCode: string
}

/** An order's parties for an e-invoice or e-way bill: the buyer (billed apart where separateBilling says so, its state
 *  then its GSTIN's), the consignee when apart from it, and the place of supply by supplyStateCode. `order` carries its
 *  delivery address as columns (phone as address_phone) and `billing_address`; `store` is the store's state code. */
export function orderSupplyParties(order: Record<string, any>, store: string) {
  const shipState = buyerStateCode(order)
  const consignee: SupplyParty = {
    name: order.full_name || order.customer_name,
    line1: order.address_line1 || '',
    city: order.city || '',
    postalCode: order.postal_code || '',
    stateCode: shipState,
  }
  const pos = supplyStateCode({ shipTo: shipState, billTo: orderBillTo(order), store })
  const bill = separateBilling(order)
  if (!bill) return { buyer: consignee, consignee: null, pos }
  const buyer: SupplyParty = {
    name: bill.full_name || order.customer_name,
    line1: bill.address_line1 || '',
    city: bill.city || '',
    postalCode: bill.postal_code || bill.pincode || '',
    stateCode: gstinStateCode(order.buyer_gstin) || buyerStateCode({ state: bill.state, postal_code: bill.postal_code || bill.pincode }),
  }
  return { buyer, consignee, pos }
}
