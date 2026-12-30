import type { ShowcaseBusiness, ShowcaseContent } from './types'

// The drawn sign of a business's trade: what a Showcase's picture place shows while it has no picture (tiles.tsx
// ImagePlaceholder), on shapes in the site's colours. Names are CODE_ICONS keys, the trade's own sign first.

const TRADES: [RegExp, string[]][] = [
  [/\b(?:bikes?|two[- ]?wheelers?|scooters?|cycles?)\b/i, ['bike', 'wrench', 'gauge']],
  [/\b(?:cars?|auto(?:mobiles?|motive)?|vehicles?|motors?|garage|tyres?|tires?|showroom)\b/i, ['car', 'wrench', 'gauge']],
  [/\b(?:bakery|bakeries|cakes?|pastr(?:y|ies)|sweets?|mithai|confectioner\w*)\b/i, ['cake', 'gift', 'heart']],
  [/\b(?:cafe|café|coffee|tea)\b/i, ['coffee', 'heart', 'sun']],
  [/\b(?:restaurants?|tiffin|catering|caterers?|kitchen|biryani|pizza|bistro|dhaba|snacks?|juice|food)\b/i, ['flame', 'coffee', 'heart']],
  [/\b(?:saloo?ns?|parlou?r|spa|makeup|beauty|barber|hair|bridal|mehndi)\b/i, ['scissors', 'sparkles', 'flower']],
  [/\b(?:boutique|sarees?|clothes|clothing|garments?|tailor\w*|stitching|fashion|textiles?|apparel|kurtas?)\b/i, ['shirt', 'scissors', 'ruler']],
  [/\b(?:jewel\w*|gold|silver|ornaments?)\b/i, ['gem', 'diamond', 'crown']],
  [/\b(?:yoga|meditation|wellness|ayurved\w*|herbal)\b/i, ['sun', 'leaf', 'moon']],
  [/\b(?:gym|fitness|zumba|pilates|sports?)\b/i, ['dumbbell', 'timer', 'zap']],
  [/\b(?:clinics?|dental|dentists?|doctors?|hospitals?|physio\w*|diagnostics?|pharmac\w*|medicals?|dermat\w*)\b/i, ['heart', 'pill', 'shield-check']],
  [/\b(?:schools?|coaching|tuition|classes|academy|institute|tutors?|training|learning|college)\b/i, ['book-open', 'award', 'globe']],
  [/\b(?:furniture|interiors?|carpent\w*|timber|woodwork|sofas?|mattress\w*|handicrafts?|curtains?)\b/i, ['home', 'ruler', 'palette']],
  [/\b(?:electronics|mobiles?|(?:smart|cell)?phones?|laptops?|computers?|appliances?|cctv|gadgets?|televisions?|chargers?)\b/i, ['smartphone', 'zap', 'headphones']],
  [/\b(?:nursery|plants?|garden\w*|florists?|flowers?)\b/i, ['sprout', 'flower', 'leaf']],
  [/\b(?:grocery|groceries|kirana|supermarket|vegetables?|fruits?|provisions?|organic|farm\w*|dairy)\b/i, ['leaf', 'shopping-bag', 'sun']],
  [/\b(?:photograph\w*|videograph\w*|studio|films?)\b/i, ['camera', 'sparkles', 'heart']],
  [/\b(?:events?|weddings?|decorators?|decor|party|parties)\b/i, ['sparkles', 'gift', 'heart']],
  [/\b(?:plumb\w*|pipes?)\b/i, ['droplet', 'wrench', 'home']],
  [/\b(?:electricians?|electricals?|solar|wiring)\b/i, ['zap', 'sun', 'wrench']],
  [/\b(?:air condition\w*|ac repair|refrigerat\w*|cooling)\b/i, ['snowflake', 'wind', 'wrench']],
  [/\b(?:painters?|painting)\b/i, ['palette', 'home', 'sparkles']],
  [/\b(?:cleaning|laundry|dry clean\w*|pest)\b/i, ['sparkles', 'droplet', 'shield-check']],
  [/\b(?:contractors?|construction|builders?|civil)\b/i, ['home', 'ruler', 'wrench']],
  [/\b(?:real estate|propert(?:y|ies)|apartments?|realtors?)\b/i, ['home', 'map-pin', 'handshake']],
  [/\b(?:lawyers?|advocates?|law|legal)\b/i, ['shield', 'book-open', 'handshake']],
  [/\b(?:accountants?|tax|audit\w*|finance|insurance|loans?)\b/i, ['banknote', 'shield-check', 'handshake']],
  [/\b(?:consult\w*|architects?|agency|agencies)\b/i, ['handshake', 'ruler', 'globe']],
  [/\b(?:travels?|tours?|taxi|cabs?|holidays?|trek\w*|transport\w*)\b/i, ['globe', 'mountain', 'car']],
  [/\b(?:courier|logistics|packers|movers|delivery)\b/i, ['truck', 'package', 'map-pin']],
  [/\b(?:pets?|vets?|veterinary|dogs?|cats?)\b/i, ['dog', 'heart', 'home']],
  [/\b(?:books?|stationery|library)\b/i, ['book-open', 'feather', 'layers']],
  [/\b(?:print\w*|press|design\w*|graphics?)\b/i, ['palette', 'layers', 'feather']],
  [/\b(?:gifts?|toys?)\b/i, ['gift', 'heart', 'sparkles']],
  [/\b(?:music|instruments?|dj)\b/i, ['music', 'headphones', 'sparkles']],
  [/\b(?:hardware|paints?|tiles?|sanitary|cement|steel|building materials)\b/i, ['wrench', 'boxes', 'home']],
  [/\b(?:water|aqua|purifiers?)\b/i, ['droplet', 'waves', 'shield-check']],
  [/\b(?:watch(?:es)?|clocks?)\b/i, ['watch', 'clock', 'gem']],
  [/\b(?:baby|kids?|children|daycare|creche)\b/i, ['baby', 'heart', 'sun']],
]
// Never a star: on a page it reads as a rating nobody gave.
const ANY = ['sparkles', 'heart', 'sun']

/** The trade's signs for a business: its profession first, then its name, tagline and services; a general set else. */
export function motifFor(b: Pick<ShowcaseBusiness, 'name' | 'profession' | 'tagline'>, c?: Pick<ShowcaseContent, 'services'> | null): string[] {
  const texts = [b.profession, b.name, b.tagline, (c?.services ?? []).map(s => s?.title).join(' ')]
  for (const t of texts) {
    const hit = t && TRADES.find(([re]) => re.test(t))
    if (hit) return hit[1]
  }
  return ANY
}
