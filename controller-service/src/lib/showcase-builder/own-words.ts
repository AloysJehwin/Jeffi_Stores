import { tradeOf, wordsView, type Trade, type WordKey } from '@/lib/showcase/words'
import type { ShowcaseBusiness } from '@/lib/showcase/types'

// The owner's own words win: their tagline is the headline (or the lead when too long for one), their About the story
// and their profession the line above the headline, unless a page word is stored over it.
export const OWN_FIELDS = ['tagline', 'about', 'profession'] as const
export type OwnField = (typeof OWN_FIELDS)[number]

/** The page words the owner's `fields` fill on a page without stored words (the trade fixed, so only they differ). */
export function ownWordKeys(b: ShowcaseBusiness, trade?: Trade | null, fields: readonly OwnField[] = OWN_FIELDS): WordKey[] {
  const t = trade ?? tradeOf(b.profession)
  const without: ShowcaseBusiness = { ...b }
  for (const f of fields) delete without[f]
  const theirs = wordsView({}, b, t)
  const plain = wordsView({}, without, t)
  return (['eyebrow', 'headline', 'lead', 'story_text'] as const).filter(k => theirs[k] !== plain[k])
}
