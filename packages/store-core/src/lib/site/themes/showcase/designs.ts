import type { ShowcaseDesign } from './types'

// The ready-made Showcase designs: each a look, a plan (studio/plan-showcase.ts) and its sections in page order, as
// version ids (versions/<look>.json). Within a look the designs differ in their opening, in how services and reviews
// are shown and in what follows what. A design's needs are what it must have to look as meant; designPage swaps or
// drops a section whose own needs a business does not meet.

const d = (id: string, plan: string, name: string, sections: string[], trades: ShowcaseDesign['trades'], needs: ShowcaseDesign['needs'] = []): ShowcaseDesign => {
  const look = id.split('-')[0] as ShowcaseDesign['look']
  return { id, look, plan, name, sections: sections.map(s => `${look}/${s}`), trades, needs }
}

export const SHOWCASE_DESIGNS: ShowcaseDesign[] = [
  d('glass-local', 'local', 'Glass Corner', ['header.pill', 'opening.card', 'services.list', 'reviews.cards', 'questions.panel', 'contact.form', 'footer.slim'], ['food', 'beauty', 'shop', 'repair'], ['hours']),
  d('glass-portfolio', 'portfolio', 'Glass Gallery', ['header.pill', 'opening.photo', 'work.mosaic', 'services.cards', 'reviews.single', 'call.band', 'contact.full', 'footer.slim'], ['events', 'beauty', 'stay', 'other'], ['photo', 'work3']),
  d('glass-trusted', 'trusted', 'Glass Proof', ['header.pill', 'opening.centered', 'numbers.band', 'reviews.cards', 'services.cards', 'why.three', 'questions.panel', 'visit.card', 'contact.form', 'footer.slim'], ['health', 'office', 'teaching'], ['reviews2']),
  d('glass-personal', 'personal', 'Glass Story', ['header.pill', 'opening.split', 'story.split', 'services.list', 'steps.three', 'reviews.single', 'contact.full', 'footer.slim'], ['teaching', 'health', 'beauty', 'office'], ['photo', 'story']),
  d('minimalist-local', 'local', 'Quiet Local', ['header.bar', 'opening.facts', 'services.list', 'reviews.columns', 'questions.centered', 'contact.form', 'footer.columns'], ['food', 'shop', 'beauty', 'repair'], ['hours']),
  d('minimalist-portfolio', 'portfolio', 'Quiet Frame', ['header.bar', 'opening.wide', 'work.mosaic', 'services.columns', 'reviews.single', 'contact.full', 'footer.columns'], ['events', 'stay', 'office', 'beauty'], ['photo', 'work3']),
  d('minimalist-personal', 'personal', 'Quiet Story', ['header.bar', 'opening.split', 'story.figure', 'why.columns', 'services.list', 'reviews.columns', 'call.line', 'contact.full', 'footer.columns'], ['health', 'teaching', 'office'], ['photo', 'story']),
  d('minimalist-practical', 'practical', 'Quiet Practical', ['header.bar', 'opening.type', 'services.columns', 'steps.lines', 'numbers.row', 'questions.centered', 'visit.lines', 'contact.form', 'footer.columns'], ['repair', 'office', 'teaching', 'other']),
  d('brutalist-practical', 'practical', 'Bold Practical', ['header.block', 'opening.statement', 'services.table', 'steps.numbered', 'call.strip', 'reviews.blocks', 'questions.list', 'contact.full', 'footer.slim'], ['repair', 'office', 'other'], ['services3']),
  d('brutalist-portfolio', 'portfolio', 'Bold Gallery', ['header.block', 'opening.photo', 'work.carousel', 'services.blocks', 'reviews.single', 'call.strip', 'visit.block', 'contact.form', 'footer.slim'], ['events', 'beauty', 'shop'], ['photo', 'work3']),
  d('brutalist-trusted', 'trusted', 'Bold Proof', ['header.block', 'opening.poster', 'numbers.blocks', 'reviews.blocks', 'why.blocks', 'services.table', 'questions.list', 'contact.full', 'footer.slim'], ['office', 'health', 'teaching'], ['reviews2']),
  d('brutalist-local', 'local', 'Bold Local', ['header.block', 'opening.facts', 'services.blocks', 'story.block', 'reviews.blocks', 'questions.list', 'contact.form', 'footer.slim'], ['food', 'shop', 'repair'], ['hours']),
]
