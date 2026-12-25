import { getStateCode } from '@jeffi/gst'
import { stateFromPincode } from './india-pincode-state'

/** The two-digit GST code of the buyer's state, by its name, else by the PIN ("Jammu & Kashmir", "Tamilnadu"); '' when
 *  neither says. */
export const buyerStateCode = (address: { state?: string | null; postal_code?: string | null }): string =>
  getStateCode(address.state ?? '') || getStateCode(stateFromPincode(address.postal_code) ?? '')
