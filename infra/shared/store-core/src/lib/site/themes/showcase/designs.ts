import type { ShowcaseDesign } from './types'

// The ready-made Showcase designs: each a look, a plan (studio/plan-showcase.ts) and its sections in page order, as
// version ids (versions/<look>.json). Within a look the designs differ in their opening, in how services and reviews
// are shown and in what follows what. A design's needs are what it must have to look as meant; designPage swaps or
// drops a section whose own needs a business does not meet.

const d = (id: string, plan: string, name: string, sections: string[], trades: ShowcaseDesign['trades'], needs: ShowcaseDesign['needs'] = [], kinds?: string[]): ShowcaseDesign => {
  const look = id.split('-')[0] as ShowcaseDesign['look']
  return { id, look, plan, name, sections: sections.map(s => `${look}/${s}`), trades, needs, ...(kinds ? { kinds } : {}) }
}

export const SHOWCASE_DESIGNS: ShowcaseDesign[] = [
  d('glass-local', 'local', 'Glass Corner', ['header.pill', 'opening.card', 'services.list', 'reviews.cards', 'questions.panel', 'contact.form', 'footer.slim'], ['food', 'beauty', 'shop', 'repair'], ['hours']),
  d('glass-portfolio', 'portfolio', 'Glass Gallery', ['header.pill', 'opening.photo', 'work.mosaic', 'services.cards', 'reviews.single', 'call.band', 'contact.full', 'footer.slim'], ['events', 'beauty', 'stay', 'other'], ['photo', 'work3']),
  d('glass-trusted', 'trusted', 'Glass Proof', ['header.pill', 'opening.centered', 'numbers.band', 'reviews.cards', 'services.cards', 'why.three', 'questions.panel', 'visit.card', 'contact.form', 'footer.slim'], ['health', 'office', 'teaching'], ['reviews2']),
  d('glass-personal', 'personal', 'Glass Story', ['header.pill', 'opening.split', 'story.split', 'services.list', 'steps.three', 'reviews.single', 'contact.full', 'footer.slim'], ['teaching', 'health', 'beauty', 'office'], ['photo', 'story']),
  d('minimalist-local', 'local', 'Quiet Local', ['header.bar', 'opening.facts', 'services.list', 'reviews.columns', 'questions.centered', 'contact.form', 'footer.columns'], ['food', 'shop', 'beauty', 'repair'], ['hours']),
  d('minimalist-portfolio', 'portfolio', 'Quiet Frame', ['header.bar', 'opening.wide', 'work.mosaic', 'services.columns', 'reviews.single', 'contact.full', 'footer.columns'], ['events', 'stay', 'office', 'beauty'], ['photo', 'work3']),
  d('minimalist-personal', 'personal', 'Quiet Story', ['header.bar', 'opening.split', 'story.figure', 'why.columns', 'services.list', 'reviews.single', 'call.line', 'contact.full', 'footer.columns'], ['health', 'teaching', 'office'], ['photo', 'story']),
  d('minimalist-practical', 'practical', 'Quiet Practical', ['header.bar', 'opening.type', 'services.columns', 'steps.lines', 'numbers.row', 'questions.centered', 'visit.lines', 'contact.form', 'footer.columns'], ['repair', 'office', 'teaching', 'other']),
  d('brutalist-practical', 'practical', 'Bold Practical', ['header.block', 'opening.statement', 'services.table', 'steps.numbered', 'call.strip', 'reviews.single', 'questions.list', 'contact.full', 'footer.slim'], ['repair', 'office', 'other'], ['services3']),
  d('brutalist-portfolio', 'portfolio', 'Bold Gallery', ['header.block', 'opening.photo', 'work.carousel', 'services.blocks', 'reviews.single', 'call.strip', 'visit.block', 'contact.form', 'footer.slim'], ['events', 'beauty', 'shop'], ['photo', 'work3']),
  d('brutalist-trusted', 'trusted', 'Bold Proof', ['header.block', 'opening.poster', 'numbers.blocks', 'reviews.blocks', 'why.blocks', 'services.table', 'questions.list', 'contact.full', 'footer.slim'], ['office', 'health', 'teaching'], ['reviews2']),
  d('brutalist-local', 'local', 'Bold Local', ['header.block', 'opening.facts', 'services.blocks', 'story.block', 'reviews.blocks', 'questions.list', 'contact.form', 'footer.slim'], ['food', 'shop', 'repair'], ['hours']),
  d('editorial-personal', 'personal', 'Journal Feature', ['header.masthead', 'opening.feature', 'story.column', 'services.index', 'steps.columns', 'reviews.pullquote', 'contact.full', 'footer.colophon'], ['teaching', 'health', 'office', 'other'], ['photo', 'story']),
  d('editorial-portfolio', 'portfolio', 'Journal Cover', ['header.masthead', 'opening.cover', 'work.spread', 'services.columns', 'reviews.letters', 'call.banner', 'contact.form', 'footer.colophon'], ['events', 'stay', 'food', 'beauty'], ['photo', 'work3']),
  d('editorial-trusted', 'trusted', 'Journal Front Page', ['header.masthead', 'opening.frontpage', 'numbers.ledger', 'reviews.columns', 'services.features', 'why.essay', 'questions.qa', 'contact.full', 'footer.colophon'], ['office', 'health', 'teaching'], ['reviews2']),
  d('editorial-local', 'local', 'Journal Letter', ['header.masthead', 'opening.letter', 'services.index', 'reviews.letters', 'questions.qa', 'visit.column', 'contact.form', 'footer.colophon'], ['food', 'shop', 'repair', 'stay'], ['hours']),
  d('playful-local', 'local', 'Corner Shop', ['header.pill', 'opening.collage', 'services.chips', 'reviews.bubbles', 'questions.bubbles', 'visit.card', 'contact.form', 'footer.wave'], ['food', 'shop', 'beauty', 'repair'], ['hours', 'photos3']),
  d('playful-portfolio', 'portfolio', 'Scrapbook', ['header.pill', 'opening.sticker', 'work.polaroids', 'services.cards', 'reviews.sticker', 'call.band', 'contact.form', 'footer.wave'], ['events', 'beauty', 'teaching', 'other'], ['photo', 'work3']),
  d('playful-personal', 'personal', 'Hello', ['header.pill', 'opening.wave', 'story.scrapbook', 'services.stack', 'steps.path', 'reviews.carousel', 'contact.full', 'footer.wave'], ['teaching', 'health', 'beauty', 'other'], ['story']),
  d('playful-trusted', 'trusted', 'Bright and Clear', ['header.pill', 'opening.bubble', 'services.cards', 'why.bubbles', 'numbers.stickers', 'reviews.bubbles', 'questions.bubbles', 'contact.full', 'footer.wave'], ['health', 'office', 'teaching'], ['reviews2']),
  d('crafted-personal', 'personal', 'Workshop', ['header.warm', 'opening.workshop', 'story.split', 'services.alternating', 'steps.recipe', 'reviews.single', 'contact.full', 'footer.warm'], ['teaching', 'beauty', 'health', 'other'], ['photo', 'story']),
  d('crafted-portfolio', 'portfolio', 'Album', ['header.warm', 'opening.hearth', 'work.album', 'services.labels', 'reviews.notes', 'call.band', 'contact.form', 'footer.warm'], ['events', 'beauty', 'repair', 'other'], ['work3']),
  d('crafted-local', 'local', 'Market Stall', ['header.warm', 'opening.basket', 'services.list', 'reviews.carousel', 'questions.warm', 'visit.card', 'contact.form', 'footer.warm'], ['food', 'shop', 'stay'], ['hours', 'photos3']),
  d('crafted-trusted', 'trusted', 'Open House', ['header.warm', 'opening.bunting', 'numbers.tags', 'services.list', 'why.stitched', 'reviews.notes', 'questions.warm', 'contact.full', 'footer.warm'], ['stay', 'food', 'teaching', 'health'], ['reviews2']),
  d('bazaar-local', 'local', 'Market Lane', ['header.dense', 'opening.grid', 'services.tiles', 'reviews.grid', 'questions.compact', 'visit.map', 'contact.form', 'footer.dense'], ['food', 'shop', 'repair'], ['hours', 'photos3']),
  d('bazaar-practical', 'practical', 'Rate Card', ['header.dense', 'opening.counter', 'services.pricelist', 'steps.compact', 'reviews.top', 'call.strip', 'contact.form', 'footer.dense'], ['repair', 'beauty', 'other'], ['hours', 'prices']),
  d('bazaar-trusted', 'trusted', 'Crowd Favourite', ['header.dense', 'opening.ticker', 'numbers.band', 'reviews.grid', 'services.rows', 'why.badges', 'questions.compact', 'contact.full', 'footer.dense'], ['food', 'teaching', 'shop'], ['reviews2']),
  // Made for sweets, snacks and bakeries (trades.ts kinds): what they sell first, a story, reasons, then where to come.
  d('bazaar-sweets', 'local', 'Sweet Counter', ['header.dense', 'opening.festive', 'services.tiles', 'why.badges', 'story.compact', 'work.wall', 'reviews.strip', 'questions.compact', 'visit.map', 'contact.form', 'footer.dense'], ['food', 'shop'], ['photo'], ['sweets', 'snacks']),
  d('crafted-sweets', 'local', 'Mithai Tray', ['header.warm', 'opening.tray', 'services.labels', 'story.split', 'why.stitched', 'work.album', 'reviews.carousel', 'questions.warm', 'visit.card', 'contact.form', 'footer.warm'], ['food'], ['photo'], ['sweets', 'snacks']),
  d('bazaar-portfolio', 'portfolio', 'Shop Window', ['header.dense', 'opening.banner', 'work.wall', 'services.rows', 'reviews.strip', 'call.strip', 'contact.full', 'footer.dense'], ['events', 'beauty', 'shop'], ['photo', 'work3']),
  d('luxury-personal', 'personal', 'Atelier', ['header.centered', 'opening.portrait', 'story.atelier', 'services.menu', 'steps.ritual', 'reviews.single', 'contact.full', 'footer.quiet'], ['beauty', 'health', 'teaching', 'other'], ['photo', 'story']),
  d('luxury-portfolio', 'portfolio', 'Maison', ['header.centered', 'opening.panorama', 'work.salon', 'services.gallery', 'reviews.carousel', 'call.evening', 'contact.form', 'footer.quiet'], ['events', 'beauty', 'stay', 'other'], ['photo', 'work3']),
  d('luxury-trusted', 'trusted', 'Reserve', ['header.centered', 'opening.invitation', 'why.trio', 'numbers.quiet', 'reviews.duo', 'services.split', 'contact.full', 'footer.quiet'], ['stay', 'food', 'health', 'office'], ['reviews2']),
  d('luxury-local', 'local', 'Salon', ['header.centered', 'opening.monogram', 'reviews.duo', 'services.menu', 'visit.salon', 'questions.quiet', 'contact.form', 'footer.quiet'], ['beauty', 'food', 'stay'], ['map']),
  d('soft-personal', 'personal', 'Gentle Hello', ['header.soft', 'opening.welcome', 'story.soft', 'services.list', 'steps.soft', 'reviews.single', 'contact.full', 'footer.soft'], ['teaching', 'health', 'beauty', 'other'], ['story']),
  d('soft-local', 'local', 'Neighbourhood', ['header.soft', 'opening.card', 'services.cards', 'reviews.carousel', 'visit.soft', 'questions.soft', 'contact.form', 'footer.soft'], ['health', 'food', 'shop', 'teaching'], ['photo', 'map']),
  d('soft-trusted', 'trusted', 'Kind Words', ['header.soft', 'opening.cloud', 'numbers.soft', 'reviews.cards', 'services.feature', 'why.soft', 'questions.soft', 'contact.full', 'footer.soft'], ['health', 'teaching', 'office', 'beauty'], ['reviews2']),
  d('soft-portfolio', 'portfolio', 'Soft Gallery', ['header.soft', 'opening.frame', 'work.soft', 'services.cards', 'reviews.single', 'call.soft', 'contact.form', 'footer.soft'], ['beauty', 'events', 'teaching', 'other'], ['photo', 'work3']),
  d('poster-practical', 'practical', 'Billboard', ['header.bar', 'opening.billboard', 'services.rows', 'steps.big', 'reviews.wall', 'questions.stack', 'call.marquee', 'contact.full', 'footer.big'], ['repair', 'food', 'events', 'other'], ['prices']),
  d('poster-portfolio', 'portfolio', 'Gallery Wall', ['header.bar', 'opening.split', 'work.grid', 'services.board', 'reviews.shout', 'call.marquee', 'contact.form', 'footer.big'], ['events', 'beauty', 'shop', 'other'], ['photo', 'work3']),
  d('poster-trusted', 'trusted', 'Headline', ['header.bar', 'opening.ticket', 'numbers.giant', 'services.spotlight', 'reviews.strip', 'why.blocks', 'questions.stack', 'contact.full', 'footer.big'], ['teaching', 'health', 'office', 'food'], ['reviews2']),
  d('poster-local', 'local', 'Market Day', ['header.bar', 'opening.stack', 'services.board', 'reviews.wall', 'questions.stack', 'visit.block', 'contact.form', 'footer.big'], ['food', 'shop', 'repair', 'beauty'], ['photo', 'map']),
]
