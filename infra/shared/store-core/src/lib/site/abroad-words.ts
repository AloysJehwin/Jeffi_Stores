import type { SampleCatalog } from './data/types'

// Starter content (site packs, section templates, ready-made themes and their sample products) is written for India. A
// store abroad gets it with these phrases said its way. site-abroad-words.test.ts walks all of it for Indian words left.
type Words = readonly (readonly [string | RegExp, string])[]

const SAID: Words = [
  // Site packs
  ['Complimentary shipping across India', 'Complimentary shipping'],
  [/^Festive offers live: .+$/, 'Festive offers are live'],
  ['Bulk pricing, GST invoices,', 'Bulk pricing, tax invoices,'],
  ['Can I get GST invoices?', 'Do invoices carry our tax ID?'],
  ['Every order carries a GST invoice with your GSTIN.', 'Yes. Your company and its tax ID stand on every invoice.'],
  ['couture, handloom and', 'couture, weaving and'],
  // Section templates
  ['Do you offer GST invoices?', 'Do I get an invoice?'],
  ['Yes. Add your GSTIN at checkout and the invoice carries it.', 'Yes, with every order. You find it on the order page.'],
  ['UPI, cards, net banking and wallets, and cash on delivery where it is offered.', 'The checkout lists every way to pay for your address.'],
  ['Payments go through a PCI-compliant gateway; we never see or store your card details.', 'Yes. We never see or store your card details.'],
  // Ready-made themes: what their sections say
  // (the field for a pincode isn't there abroad)
  ['Check delivery to your pincode', 'Delivery and returns'],
  ['Enter your pincode to see when it reaches you.', 'You see the delivery options for your address at checkout.'],
  ['send us your pin code', 'send us your postal code'],
  ['"Cash on delivery"', '"Payment"'],
  ['Do you offer cash on delivery?', 'How can I pay?'],
  [', including cash on delivery where we offer it, are listed', ' are listed'],
  // The planner's section ideas and the parts it is offered
  ['the pincode check with its policies', 'the delivery and return policies'],
  ['tier pricing and GST invoices', 'tier pricing and tax invoices'],
  ['Subtotal, GST, the applied', 'Subtotal, tax, the applied'],
  ['(subtotal, GST, coupon, delivery, COD fee, total)', '(subtotal, tax, coupon, delivery, total)'],
  [', free or paid, and any COD fee)', ', free or paid)'],
  ['Pincode delivery check; policies adds the free delivery, returns,', 'What the shopper should know about delivery; policies adds the returns,'],
  // …and the notes their sections are designed again from
  [/,? (?:which|the way) Indian shoppers [^,.;]+/g, ''],
  [/(?: from)? (?:across|around|anywhere in) India\b/g, ''],
  [/\bIndian (shoppers|store)\b/g, '$1'],
  [/ \(UPI, [^)]+\)/g, ''],
  [' including cash on delivery', ''],
  [/\bCOD\b|cash on delivery/g, 'payment'],
  ['pincode delivery check', 'delivery check'],
  [/\bfrom (a )?(?:kurta|saree)/g, 'from $1shirt'],
]

// The sample products: those only India knows stay out (INDIAN_GOODS), the rest is said plainly.
const INDIAN_GOODS = /kurta|dupatta|dosa|thali|bhringraj|amla|kokum/i
const SAMPLE_SAID: Words = [
  // Fashion
  ['over tees and kurtas', 'over tees and shirts'],
  ['with a kurta or a tee', 'with a shirt or a tee'],
  ['Handloom cotton', 'Handwoven cotton'],
  ['handloom texture', 'handwoven texture'],
  ['Patna Weave Co.', 'Weave & Co.'],
  ['patna-weave-co', 'weave-and-co'],
  ['Festive Edit: Up to 30% off kurtas', 'Season Edit: Up to 30% off linen'],
  ['Handpicked block prints and chikankari for every celebration.', 'Handpicked shirts, sets and jackets for warm days.'],
  ['Shop Kurtas', 'Shop the edit'],
  [/Free shipping on orders above \p{Sc}999/gu, 'Free shipping on your first order'],
  // Beauty
  ['Hair oils, shampoos and treatments', 'Serums, conditioners and treatments'],
  ['Indian sun', 'sun'],
  ['with Indian skin tones', 'with many skin tones'],
  ['Neem & Glow', 'Leaf & Glow'],
  ['neem-glow', 'leaf-glow'],
  ['with neem extract', 'with aloe extract'],
  ['Neem leaf', 'Aloe leaf'],
  ['fresh neem leaves', 'fresh green leaves'],
  ['Himalaya Roots', 'Mountain Roots'],
  ['himalaya-roots', 'mountain-roots'],
  // Home
  ['Pans, kadais, pressure', 'Pans, casseroles, pressure'],
  [' for Indian kitchens', ''],
  ['busy Indian kitchens', 'busy kitchens'],
  ['Kadai', 'Casserole'],
  ['kadai', 'casserole'],
  ['Copper Bottom Tope', 'Copper Bottom Pot'],
  [/\btope\b/g, 'pot'],
  ['dals and kheer', 'stews and sauces'],
  ['simmering dal', 'simmering stew'],
  ['for dals, rice', 'for stews, rice'],
  ['for dals, spices', 'for grains, spices'],
  ['with dals and', 'with grains and'],
  ['katoris', 'small bowls'],
  ['rice, atta and sooji', 'rice, flour and sugar'],
  ['Jaipur Print', 'Block Print'],
  ['jaipur-print', 'block-print'],
  ['classic Jaipur motif', 'classic motif'],
  ['Handloom-woven', 'Hand-woven'],
  ['handloom cotton', 'woven cotton'],
  [/\bchai\b/g, 'tea'],
  ['Gharana Crafts', 'Homestead Crafts'],
  ['gharana-crafts', 'homestead-crafts'],
]

/** Who wrote a sample catalogue's reviews, for a store abroad. */
export const PEOPLE_ABROAD = ['Anna S.', 'Lukas K.', 'Maria P.', 'David N.', 'Sofia R.', 'Daniel A.', 'Laura V.', 'Jonas M.', 'Emma D.', 'Paul G.']

export const saidAbroad = (text: string, words: Words = SAID): string =>
  words.reduce((s, [was, now]) => (typeof was === 'string' ? s.replaceAll(was, now) : s.replace(was, now)), text)

/** Plain data (a template, a page doc, a page's ideas) with every text said for a store abroad. */
export const sayAbroad = <T>(value: T, words: Words = SAID): T =>
  JSON.parse(JSON.stringify(value), (_key, v) => (typeof v === 'string' ? saidAbroad(v, words) : v))

/** A sample catalogue for a store abroad: goods, words and reviewers any shopper knows, and no place of origin. */
export function sampleAbroad(sample: SampleCatalog): SampleCatalog {
  const { products: goods, categories, reviews, ...rest } = sayAbroad(sample, [...SAID, ...SAMPLE_SAID])
  const products = goods
    .filter(p => !INDIAN_GOODS.test(p.slug))
    .map((p, i) => {
      const attributes = Array.isArray(p.attributes)
        ? p.attributes.filter(a => a.name !== 'Origin')
        : p.attributes && Object.fromEntries(Object.entries(p.attributes).filter(([name]) => name !== 'Origin'))
      return { ...p, attributes, featured: p.featured || i < 4 }
    })
  return {
    ...rest,
    products,
    categories: categories.filter(c => products.some(p => p.category === c.slug) || !goods.some(p => p.category === c.slug)),
    reviews: reviews.filter(r => products.some(p => p.slug === r.productSlug)).map((r, i) => ({ ...r, author: PEOPLE_ABROAD[i % PEOPLE_ABROAD.length] })),
  }
}
