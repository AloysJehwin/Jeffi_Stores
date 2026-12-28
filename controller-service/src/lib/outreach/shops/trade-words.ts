import type { ShopTrade } from './model'

// What a shop sells, from words somebody typed or said: "Sri Lakshmi Silks", "textile shop", "mobile accessories". Client-safe.

// In this order: "kids wear" is clothes before it is baby goods, "electrical goods" hardware before "electronics".
const WORDS: [ShopTrade, RegExp][] = [
  ['clothes', /\b(?:sarees?|saris?|textiles?|cloth(?:s|es|ing)?|garments?|fashions?|boutiques?|ready ?mades?|dress(?:es)?|silks?|kurt(?:i|a)s?|hosiery|innerwear|uniforms?|fabrics?|(?:mens?|womens?|ladies|kids|sports|ethnic) ?wear|t-?shirts?|shirts?|jeans|lehengas?|blouses?|dhot(?:i|ie)s?)\b/],
  ['shoes', /\b(?:shoes?|foot ?wears?|chappals?|sandals?|slippers?|hand ?bags?|bags?|leather|luggage)\b/],
  ['jewellery', /\b(?:jewel\w*|gold|silver|diamonds?|bangles?|covering|watch(?:es)?|necklaces?|ear ?rings?)\b/],
  ['beauty', /\b(?:cosmetics?|beauty|perfumes?|attars?|make ?up|skin ?care|hair ?care|soaps?)\b/],
  ['books', /\b(?:books?|station[ea]ry|office supplies|note ?books?)\b/],
  ['music', /\b(?:musicals?|music|guitars?|instruments?)\b/],
  ['sports', /\b(?:sports?|cycles?|bicycles?|cricket|fitness|gym equipment|outdoor)\b/],
  ['baby', /\b(?:bab(?:y|ies)|infants?|new ?born)\b/],
  ['pets', /\b(?:pets?|aquariums?)\b/],
  ['auto', /\b(?:(?:car|bike|auto(?:mobile)?|vehicle|motor(?:cycle)?|two ?wheeler) ?(?:parts?|accessor(?:y|ies)|spares?)|automobiles?|spare ?parts?|tyres?|tires?)\b/],
  ['garden', /\b(?:nurser(?:y|ies)|plants?|garden\w*|flowers?|florists?|seeds?)\b/],
  ['food', /\b(?:sweets?|baker(?:y|ies)|cakes?|snacks?|pickles?|masalas?|spices?|teas?|coffees?|chocolates?|dry ?fruits?|nuts|namkeens?|honey|savou?ries|foods?|mithai)\b/],
  ['hardware', /\b(?:hardwares?|tools?|paints?|electricals?|plumbing|building materials?|cement|pipes?)\b/],
  ['electronics', /\b(?:electronics?|mobiles?|(?:cell ?)?phones?|computers?|laptops?|appliances?|cameras?|cctv|tvs?|gadgets?)\b/],
  ['home', /\b(?:furnitures?|home ?(?:decor|needs|appliances?)|house ?wares?|utensils?|vessels?|kitchen\w*|matt?ress(?:es)?|curtains?|carpets?|lights?|lighting|lamps?|tiles?|sanitary|bath(?:room)?|interiors?|crockery|bed ?sheets?)\b/],
  ['grocery', /\b(?:grocer(?:y|ies)|super ?markets?|kiranas?|provisions?|general stores?|department(?:al)? stores?|minimarts?|marts?|rice)\b/],
  ['gifts', /\b(?:gifts?|toys?|(?:handi)?crafts?|art|frames?|potter(?:y|ies)|part(?:y|ies)|candles?|souvenirs?|fancy|pooja|puja)\b/],
]

/** The trade the first of the texts tells, or null: then nobody guesses. */
export function tradeFromWords(...texts: (string | null | undefined)[]): ShopTrade | null {
  for (const text of texts) {
    const t = (text ?? '').toLowerCase()
    const hit = t && WORDS.find(([, words]) => words.test(t))
    if (hit) return hit[0]
  }
  return null
}
