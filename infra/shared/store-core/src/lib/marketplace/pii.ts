// Marketplace payloads are stored for replays and audit. We never contact these buyers, so their
// contact details, names and street lines are dropped before storing; city, state and PIN stay for GST.

const CONTACT = /e-?mail|phone|mobile|contact_?(no|number)|^(first|last|middle)_?name$|^(customer|recipient|receiver|consignee|shopper)_?(full_?)?name$/i
const PERSON_BLOCK = /address|^buyer_?(info|details)$|^(customer|recipient|consignee)_?(info|details)?$/i
const STREET = /address_?(line)?_?\d|^street|landmark/i
const KEEP_IN_BLOCK = /^(city|state|state_?or_?region|district|pin_?code|postal_?code|zip(_?code)?|country(_?code)?)$/i

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function block(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(block)
  if (!isObj(v)) return undefined
  return Object.fromEntries(Object.entries(v).filter(([k]) => KEEP_IN_BLOCK.test(k)))
}

export function redactBuyerPii<T>(value: T): T {
  if (Array.isArray(value)) return value.map(redactBuyerPii) as T
  if (!isObj(value)) return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) {
    if (CONTACT.test(k) || STREET.test(k)) continue
    if (PERSON_BLOCK.test(k)) {
      const kept = block(v)
      if (kept !== undefined) out[k] = kept
      continue
    }
    out[k] = redactBuyerPii(v)
  }
  return out as T
}
