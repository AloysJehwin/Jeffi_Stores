import { READING, tradeOf, wordsView, type ShowcaseWords, type Trade, type WordKey } from '@/lib/showcase/words'
import type { ShowcaseBusiness } from '@/lib/showcase/types'
import { kindOfBusiness } from '@/lib/site/themes/showcase'

// The owner's own words win: their tagline is the headline (or the lead when too long for one), their About the story
// and their profession the line above the headline, unless a page word is stored over it.
export const OWN_FIELDS = ['tagline', 'about', 'profession'] as const
export type OwnField = (typeof OWN_FIELDS)[number]

/**
 * The page words the owner's `fields` fill on a page without stored words (the trade fixed, so only they differ).
 * `fresh` for a page drawn by the current generator (READING), which shows its kind's neutral words.
 */
export function ownWordKeys(b: ShowcaseBusiness, trade?: Trade | null, fields: readonly OwnField[] = OWN_FIELDS, fresh = false): WordKey[] {
  const t = trade ?? tradeOf(b.profession, null, fresh)
  const without: ShowcaseBusiness = { ...b }
  for (const f of fields) delete without[f]
  const none: ShowcaseWords = fresh ? { reading: READING } : {}
  // The same kind of business on both sides: only the owner's own texts differ.
  const kind = kindOfBusiness({ category: b.profession, name: b.name }, t)
  const theirs = wordsView(none, b, t, kind)
  // Without the kind's own line above the headline, which may say just what their profession says ("Bakery").
  const say = { ...kind.say }
  delete say.eyebrow
  const plain = wordsView(none, without, t, { ...kind, say })
  return (['eyebrow', 'headline', 'lead', 'story_text'] as const).filter(k => theirs[k] !== plain[k])
}
