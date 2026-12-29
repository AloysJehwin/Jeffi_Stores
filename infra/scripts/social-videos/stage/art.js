// Product art for the storefront mock-ups: a tint and a lucide icon per tile, plus made-up
// category chips. Pure data so build-icons.mjs can read the icon names in Node.
const T = {
  sand: ['#f2e4c4', '#8b6a2b'], rose: ['#f5e1df', '#7b1e3a'], sage: ['#e6e6cf', '#5e6e42'], clay: ['#f1d9c7', '#9a4a2a'],
  sky: ['#dfe8ef', '#2f5f8a'], plum: ['#eadcea', '#6a2d5f'], mint: ['#dcebe0', '#2f6b4a'], ink: ['#e4e1ea', '#35304a'],
}
const k = (cats, tints, icons) => ({ cats, tiles: icons.map((ic, i) => ({ icon: ic, bg: T[tints[i % tints.length]][0], fg: T[tints[i % tints.length]][1] })) })

export const KINDS = {
  kirana: k(['Staples', 'Oils', 'Masala'], ['sand', 'clay', 'sage', 'rose'], ['wheat', 'droplets', 'sprout', 'package']),
  fashion: k(['New in', 'Kurtas', 'Tops'], ['rose', 'plum', 'sand', 'sky'], ['shirt', 'shopping-bag', 'scissors', 'gem']),
  saree: k(['Silk', 'Cotton', 'Festive'], ['plum', 'rose', 'sand', 'clay'], ['sparkles', 'flower-2', 'gem', 'gift']),
  footwear: k(['Sneakers', 'Sandals', 'Formal'], ['sky', 'sand', 'ink', 'clay'], ['footprints', 'shopping-bag', 'star', 'tag']),
  electronics: k(['Audio', 'Laptops', 'Wearables'], ['ink', 'sky', 'sand', 'mint'], ['headphones', 'laptop', 'watch', 'speaker']),
  mobile: k(['Phones', 'Cases', 'Chargers'], ['ink', 'sky', 'rose', 'sand'], ['smartphone', 'tablet', 'battery-charging', 'headphones']),
  hardware: k(['Power tools', 'Hand tools', 'Safety'], ['clay', 'sand', 'sky', 'sage'], ['drill', 'wrench', 'hammer', 'hard-hat']),
  bakery: k(['Breads', 'Cakes', 'Cookies'], ['sand', 'rose', 'clay', 'plum'], ['croissant', 'cake-slice', 'cookie', 'wheat']),
  sweets: k(['Mithai', 'Dry fruit', 'Gift boxes'], ['sand', 'rose', 'clay', 'plum'], ['candy', 'gift', 'cookie', 'sparkles']),
  pharmacy: k(['Wellness', 'Baby care', 'Devices'], ['mint', 'sky', 'rose', 'sand'], ['pill', 'heart-pulse', 'baby', 'thermometer']),
  beauty: k(['Skin', 'Hair', 'Fragrance'], ['rose', 'plum', 'sand', 'mint'], ['sparkles', 'spray-can', 'flower', 'droplets']),
  home: k(['Kitchen', 'Decor', 'Storage'], ['sage', 'sand', 'clay', 'sky'], ['cooking-pot', 'lamp', 'flower-2', 'package']),
  furniture: k(['Living', 'Bedroom', 'Study'], ['sand', 'clay', 'sage', 'ink'], ['sofa', 'bed', 'armchair', 'lamp-desk']),
  books: k(['Fiction', 'Exam prep', 'Kids'], ['plum', 'sand', 'sky', 'rose'], ['book-open', 'book', 'notebook', 'library']),
  stationery: k(['Notebooks', 'Pens', 'Art'], ['sky', 'sand', 'rose', 'mint'], ['notebook', 'pen', 'palette', 'ruler']),
  toys: k(['Blocks', 'Puzzles', 'Outdoor'], ['sky', 'rose', 'sand', 'mint'], ['toy-brick', 'puzzle', 'rocket', 'gamepad-2']),
  sports: k(['Fitness', 'Cricket', 'Cycling'], ['mint', 'sky', 'sand', 'clay'], ['dumbbell', 'trophy', 'bike', 'volleyball']),
  jewellery: k(['Gold', 'Silver', 'Bridal'], ['sand', 'ink', 'rose', 'plum'], ['gem', 'crown', 'sparkles', 'diamond']),
  spices: k(['Whole', 'Ground', 'Blends'], ['clay', 'sand', 'rose', 'sage'], ['flame', 'leaf', 'sprout', 'package']),
  organic: k(['Grains', 'Produce', 'Pantry'], ['sage', 'mint', 'sand', 'clay'], ['leaf', 'carrot', 'apple', 'wheat']),
  pets: k(['Food', 'Toys', 'Care'], ['sand', 'sky', 'mint', 'rose'], ['bone', 'paw-print', 'fish', 'heart']),
  auto: k(['Care', 'Parts', 'Accessories'], ['ink', 'clay', 'sky', 'sand'], ['car', 'wrench', 'fuel', 'cog']),
  gifts: k(['Hampers', 'Personalised', 'Cards'], ['rose', 'sand', 'plum', 'mint'], ['gift', 'heart', 'sparkles', 'package']),
  handicraft: k(['Pottery', 'Textiles', 'Brass'], ['clay', 'sand', 'plum', 'sage'], ['palette', 'brush', 'flower-2', 'gem']),
}

export const artIcons = () => [...new Set(Object.values(KINDS).flatMap(v => v.tiles.map(t => t.icon)))]
