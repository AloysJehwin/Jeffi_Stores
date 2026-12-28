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
