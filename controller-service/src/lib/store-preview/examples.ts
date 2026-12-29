import type { SampleCatalog } from '@/lib/site/data/types'
import { themeSample } from '@/lib/site/themes/sample'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'
import { catalogFor } from '@controller/lib/provisioning/seed-catalog'

// The example products a preview shows until the shop's own take their place: per trade a few shelves, prices in
// rupees. No brands, list prices, badges, reviews or offers: nothing a real shop would have to stand by.

/** The sign-up form's category for a trade (`productCats`), so a taken preview fills it in. */
export const TRADE_CATEGORY: Record<ShopTrade, string> = {
  clothes: 'Fashion & Apparel', shoes: 'Fashion & Apparel', jewellery: 'Jewellery & Watches', beauty: 'Health & Beauty', gifts: 'Toys & Games',
  home: 'Home & Kitchen', food: 'Food & Groceries', grocery: 'Food & Groceries', electronics: 'Electronics & Gadgets', hardware: 'Industrial & B2B',
  books: 'Books & Stationery', sports: 'Sports & Fitness', music: 'Other', baby: 'Toys & Games', pets: 'Pet Supplies', garden: 'Agriculture & Gardening', auto: 'Automotive',
}

/** The trades with a sample catalogue of their own, with pictures (lib/site/themes/samples). */
const SAMPLED: ReadonlySet<ShopTrade> = new Set<ShopTrade>(['clothes', 'beauty', 'home', 'electronics'])

/** A new store's starter products (seed-catalog.ts) on shelves. */
const SHELVES: Record<string, Record<string, string[]>> = {
  'Jewellery & Watches': {
    'Earrings & Rings': ['Silver Stud Earrings', 'Oxidised Jhumkas', 'Stackable Rings Set'],
    'Necklaces & Bracelets': ['Gold-Plated Chain', 'Kundan Necklace Set', 'Pearl Bracelet'],
    'Watches & Boxes': ['Analog Steel Watch', 'Leather Strap Watch', 'Digital Sports Watch', 'Jewellery Organiser Box'],
  },
  'Food & Groceries': {
    Staples: ['Cold Pressed Oil 1L', 'Basmati Rice 5kg', 'Whole Wheat Atta 5kg', 'Millet Mix 1kg'],
    'Snacks & Sweets': ['Mixed Nuts 500g', 'Dark Chocolate Pack', 'Organic Honey 500g'],
    'Tea, Coffee & Spices': ['Filter Coffee 250g', 'Green Tea 100 bags', 'Spice Sampler Box'],
  },
  'Industrial & B2B': {
    Tools: ['Cordless Drill 18V', 'Torque Wrench', 'Digital Vernier Caliper', 'Measuring Tape 8m'],
    Safety: ['Safety Helmet', 'Cut-Resistant Gloves', 'Safety Goggles'],
    'Fixings & Storage': ['Hex Bolt Assortment', 'Tool Storage Box', 'Industrial Adhesive'],
  },
  'Books & Stationery': {
    'Notebooks & Paper': ['Hardbound Notebook A5', 'Leather Journal', 'Sketch Pad A4', 'Sticky Notes Bundle'],
    Pens: ['Fountain Pen', 'Gel Pen Set', 'Highlighter Pack'],
    Desk: ['Desk Organiser', 'Book Stand', 'Document Folder'],
  },
  'Sports & Fitness': {
    Training: ['Adjustable Dumbbell', 'Resistance Band Set', 'Skipping Rope', 'Ankle Weights Pair'],
    'Yoga & Recovery': ['Yoga Mat 6mm', 'Foam Roller'],
    'Wear & Bottles': ['Running Shorts', 'Gym Gloves', 'Water Bottle 1L', 'Protein Shaker'],
  },
  'Pet Supplies': {
    'Food & Bowls': ['Dry Dog Food 3kg', 'Cat Food Pouches', 'Steel Feeding Bowl'],
    'Beds & Toys': ['Pet Bed Medium', 'Cat Scratching Post', 'Chew Toy Pack'],
    'Walks & Care': ['Dog Leash and Collar', 'Travel Carrier', 'Grooming Brush', 'Pet Shampoo 500ml'],
  },
  'Agriculture & Gardening': {
    'Pots & Soil': ['Ceramic Planter', 'Grow Bags Pack', 'Cocopeat Block 5kg'],
    'Garden Tools': ['Garden Tool Set', 'Pruning Shears', 'Gardening Gloves', 'Knapsack Sprayer 16L'],
    Watering: ['Watering Can 5L', 'Garden Hose 15m', 'Drip Irrigation Kit'],
  },
  Automotive: {
    'In the Car': ['Car Phone Holder', 'Dashcam 1080p', 'Seat Cushion'],
    Cleaning: ['Microfibre Cloth Pack', 'Car Shampoo 1L', 'Vent Air Fresheners'],
    'Tools & Covers': ['Tyre Inflator', 'Jump Starter', 'Tool Kit 46 Piece', 'Bike Cover'],
  },
}

type Item = [name: string, rupees: number, words: string]

/** Trades whose starter products would not look like the shop. */
const OWN: Partial<Record<ShopTrade, Record<string, Item[]>>> = {
  shoes: {
    'Sneakers & Sports': [
      ['Canvas Sneakers', 1499, 'Light everyday sneakers with a soft inner sole.'],
      ['Running Shoes', 2499, 'Cushioned shoes for long walks and daily runs.'],
      ['Slip-On Walking Shoes', 1799, 'Easy to put on, comfortable all day.'],
    ],
    'Formal & Casual': [
      ['Leather Loafers', 2799, 'Classic loafers that go from work to weekend.'],
      ['Derby Shoes', 2999, 'Laced shoes with a clean, formal shape.'],
      ['Ankle Boots', 3299, 'Sturdy boots with a side zip.'],
    ],
    Sandals: [
      ['Everyday Sandals', 899, 'Soft straps and a flat, firm sole.'],
      ['Rubber Flip-Flops', 399, 'For home, beach and rainy days.'],
    ],
    'Bags & Belts': [
      ['Everyday Backpack', 1599, 'Padded straps and a pocket for a laptop.'],
      ['Leather Belt', 999, 'A plain belt with a metal buckle.'],
      ['Canvas Tote Bag', 799, 'Roomy, light and easy to fold.'],
      ['Bifold Wallet', 899, 'Slim, with room for six cards.'],
    ],
  },
  gifts: {
    'For the Home': [
      ['Scented Candle Trio', 799, 'Three small candles in glass jars.'],
      ['Wooden Photo Frame', 499, 'For one large picture, to stand or hang.'],
      ['Ceramic Mug Pair', 599, 'Two mugs in matching colours.'],
      ['String Lights', 449, 'Warm light for a wall or a window.'],
    ],
    'Gift Boxes': [
      ['Gift Hamper', 1499, 'A filled basket, ready to hand over.'],
      ['Chocolate Gift Box', 899, 'Assorted chocolates in a ribboned box.'],
    ],
    'Toys & Games': [
      ['Wooden Toy Car', 549, 'Smooth edges and wheels that roll.'],
      ['Soft Teddy Bear', 749, 'A soft bear for small hands.'],
      ['Jigsaw Puzzle', 699, 'A picture to put together on a quiet evening.'],
    ],
    'Cards & Paper': [
      ['Greeting Card Set', 249, 'Blank inside, for any occasion.'],
      ['Handmade Notebook', 399, 'Thick paper in a cloth cover.'],
      ['Gift Wrap Set', 199, 'Paper, ribbon and tags.'],
    ],
  },
  music: {
    Guitars: [
      ['Acoustic Guitar', 5999, 'A full-size guitar with a warm sound.'],
      ['Ukulele', 2499, 'Small, light and easy to learn.'],
      ['Guitar Strings', 399, 'A set of six for acoustic guitars.'],
      ['Guitar Capo', 299, 'Clamps on with one hand.'],
    ],
    'Keys & Drums': [
      ['Digital Keyboard, 61 Keys', 8999, 'With built-in rhythms and a music rest.'],
      ['Practice Drum Pad', 1299, 'Quiet practice on any table.'],
      ['Drum Sticks', 349, 'A pair with wooden tips.'],
    ],
    Accessories: [
      ['Vocal Microphone', 1999, 'For stage, home and online lessons.'],
      ['Studio Headphones', 2999, 'Closed headphones with a long cable.'],
      ['Folding Music Stand', 1199, 'Adjustable, folds into a small bag.'],
    ],
  },
  baby: {
    'Baby Clothes': [
      ['Cotton Romper Set', 799, 'Three rompers in soft cotton.'],
      ['Soft Baby Booties', 349, 'Knitted, with a ribbon to tie.'],
      ['Cotton Bibs, Pack of 5', 399, 'Easy to wash and quick to dry.'],
    ],
    'Sleep & Bath': [
      ['Muslin Swaddle Pair', 899, 'Two light cloths for warm nights.'],
      ['Baby Blanket', 999, 'Soft on both sides.'],
      ['Hooded Baby Towel', 699, 'Keeps the head warm after a bath.'],
    ],
    'Play & Mealtime': [
      ['Soft Elephant Toy', 599, 'A first friend to hold.'],
      ['Stacking Rings', 449, 'Seven rings to sort and stack.'],
      ['Wooden Rattle', 299, 'Smooth wood and a gentle sound.'],
      ['Silicone Teether', 249, 'Easy to grip, easy to clean.'],
      ['Baby Bowl and Spoon', 349, 'A bowl that stays put and a soft spoon.'],
      ['Diaper Bag', 1799, 'Many pockets and a changing mat.'],
    ],
  },
}

export const slugOf = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

function onShelves(shelves: Record<string, Item[]>): SampleCatalog {
  const names = Object.keys(shelves)
  return {
    store: { name: '' },
    categories: names.map(name => ({ slug: slugOf(name), name, parent: null, image: null })),
    brands: [],
    products: names.flatMap(name =>
      shelves[name].map(([item, price, description], i) => ({ slug: slugOf(item), name: item, price, category: slugOf(name), description, photoQuery: item, featured: i === 0, inStock: true, images: [] }))
    ),
    reviews: [],
    offers: [],
  }
}

/** The starter products by shelf, in the words of a shop abroad when it is one. */
function starters(category: string, abroad: boolean): SampleCatalog {
  const at = new Map(catalogFor(category).items.map((it, i) => [it.name, i]))
  const said = catalogFor(category, abroad).items
  const shelves = Object.entries(SHELVES[category]).map(([shelf, names]) => [shelf, names.flatMap(n => said[at.get(n) ?? -1] ?? []).map((it): Item => [it.name, it.price, it.blurb])] as const)
  return onShelves(Object.fromEntries(shelves))
}

/** The sample's shop name stands in for a brand in a few names and texts. */
const plain = (s: string) => s.replace(/\bSample Store\s+/g, '')

function sampled(category: string, abroad: boolean): SampleCatalog {
  const s = themeSample(category, { name: '' }, null, !abroad)
  return {
    ...s,
    brands: [],
    reviews: [],
    offers: [],
    products: s.products.map(p => ({ ...p, name: plain(p.name), description: plain(p.description ?? ''), mrp: null, badge: null, brand: null, photoQuery: plain(p.name) })),
  }
}

/** The example catalogue of a trade, prices in rupees. */
export function examplesFor(trade: ShopTrade, abroad: boolean): SampleCatalog {
  const own = OWN[trade]
  if (own) return onShelves(own)
  const category = TRADE_CATEGORY[trade]
  return SAMPLED.has(trade) ? sampled(category, abroad) : starters(category, abroad)
}
