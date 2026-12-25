// Starter content (site packs, section templates, ready-made themes) is written for India. A store abroad gets it with
// these phrases said its way. site-abroad-words.test.ts walks all of it for Indian words that are left.
const SAID: readonly (readonly [string | RegExp, string])[] = [
  // Site packs
  ['Complimentary shipping across India', 'Complimentary shipping'],
  [/^Festive offers live: .+$/, 'Festive offers are live'],
  ['Bulk pricing, GST invoices,', 'Bulk pricing, tax invoices,'],
  ['Can I get GST invoices?', 'Do invoices carry our tax ID?'],
  ['Every order carries a GST invoice with your GSTIN.', 'Yes. Your company and its tax ID stand on every invoice.'],
  // Section templates
  ['Do you offer GST invoices?', 'Do I get an invoice?'],
  ['Yes. Add your GSTIN at checkout and the invoice carries it.', 'Yes, with every order. You find it on the order page.'],
  ['UPI, cards, net banking and wallets, and cash on delivery where it is offered.', 'The checkout lists every way to pay for your address.'],
  ['Payments go through a PCI-compliant gateway; we never see or store your card details.', 'Yes. We never see or store your card details.'],
  // Ready-made themes: what their sections say
  ['Check delivery to your pincode', 'Check delivery to your address'],
  ['Enter your pincode to see', 'Enter your postal code to see'],
  ['send us your pin code', 'send us your postal code'],
  ['"Cash on delivery"', '"Payment"'],
  ['Do you offer cash on delivery?', 'How can I pay?'],
  [', including cash on delivery where we offer it, are listed', ' are listed'],
  // …and the notes their sections are designed again from
  [/,? (?:which|the way) Indian shoppers [^,.;]+/g, ''],
  [/(?: from)? (?:across|around|anywhere in) India\b/g, ''],
  [/\bIndian (shoppers|store)\b/g, '$1'],
  [/ \(UPI, [^)]+\)/g, ''],
  [' including cash on delivery', ''],
  [/\bCOD\b|cash on delivery/g, 'payment'],
  ['pincode delivery check', 'delivery check'],
]

/** Who wrote a sample catalogue's reviews, for a store abroad. */
export const PEOPLE_ABROAD = ['Anna S.', 'Lukas K.', 'Maria P.', 'David N.', 'Sofia R.', 'Daniel A.', 'Laura V.', 'Jonas M.', 'Emma D.', 'Paul G.']

export const saidAbroad = (text: string): string =>
  SAID.reduce((s, [was, now]) => (typeof was === 'string' ? s.replaceAll(was, now) : s.replace(was, now)), text)

/** Plain data (a template, a page doc, a plan) with every text said for a store abroad. */
export const sayAbroad = <T>(value: T): T => JSON.parse(JSON.stringify(value), (_key, v) => (typeof v === 'string' ? saidAbroad(v) : v))
