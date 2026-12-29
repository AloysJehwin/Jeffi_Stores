import type { LeadFacts } from '../lead-facts'
import type { OutreachBrief } from './brief'

/** A brief update, with the corrections only a person gives (name, owner, place) and the years they say they have run (the call's `years_running`). */
export type BriefPatch = OutreachBrief & Pick<LeadFacts, 'businessName' | 'ownerName' | 'city'> & { yearsRunning?: number | string }

/** The update as lead facts (lead-facts.ts). */
export const leadOf = (p: BriefPatch): LeadFacts => ({
  businessName: p.businessName,
  ownerName: p.ownerName,
  city: p.city,
  whatTheyDo: p.whatTheyDo,
  address: p.address,
  hours: p.hours,
  siteLanguage: p.language,
  audience: p.audience,
  style: p.style,
  contact: p.contact,
  highlights: p.highlights,
})

/** What a workflow's parameters or an agent's job give: inputs, so they fill what the contact lacks and replace nothing (lead-facts.ts). */
export interface BuildSeed {
  businessName?: string
  whatTheyDo?: string
  city?: string
  address?: string
  hours?: string
  highlights?: string[]
  language?: string
  /** Real data from the lead (see build/facts.ts): Google rating and review count, years running, the map link, notes about the business. */
  rating?: number | string
  reviewCount?: number | string
  /** Where rating and count were given when not Google (the call's `rating_source`): "Justdial", "Zomato"; none means Google. */
  ratingSource?: string
  yearsRunning?: number | string
  mapsUrl?: string
  notes?: string
  /** Reviews pasted on the start form (the input `reviews`), read into the site's reviews as they are written. */
  reviews?: string
  /** Services on the start form (the input `services`): one per line or comma-separated, or a list. They lead the site's
   *  services while it has none of its own. */
  services?: string | string[]
}
