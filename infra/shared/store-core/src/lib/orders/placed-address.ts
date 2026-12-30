/** Column of `addresses` and the name checkout sends it under. */
const SENT = [
  ['full_name', 'fullName'],
  ['phone', 'phone'],
  ['state', 'state'],
  ['address_line2', 'addressLine2'],
  ['landmark', 'landmark'],
] as const

/** These may be left empty on purpose; an empty name, phone or state was only not sent. */
const MAY_BE_EMPTY = new Set<string>(['address_line2', 'landmark'])

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase()

type Row = Record<string, any>

/** Out of the shopper's saved addresses with the street, city and postcode of this order, the one it was placed with: two
 *  people in one house, or two flats, differ only in the rest. `copy` is what the order keeps, as it was sent. */
export function placedAddress(saved: Row[], sent: Row): { id: string; copy: Row } | null {
  const differs = (row: Row) =>
    SENT.filter(([column, key]) => {
      if (sent[key] === undefined || (!sent[key] && !MAY_BE_EMPTY.has(column))) return false
      return norm(row[column]) !== norm(sent[key])
    })
  let best: Row | null = null
  for (const row of saved) if (!best || differs(row).length < differs(best).length) best = row
  if (!best) return null
  const copy = { ...best }
  for (const [column, key] of differs(best)) copy[column] = sent[key] || null
  return { id: best.id, copy }
}
