import { businessView, faqViews, pictureViews, serviceViews, statViews, testimonialViews, workViews } from '@/lib/showcase/views'
import type { ShowcaseBusiness, ShowcaseContent } from '@/lib/showcase/types'
import type { Need } from './types'

/** What a business has of the things a section version can need (types.ts NEEDS), from what its page would show. */
export function needsOf(business: ShowcaseBusiness, content: ShowcaseContent): Need[] {
  const b = businessView(business)
  const pictures = pictureViews(content).filter(p => p.image).length
  const services = serviceViews(content)
  const priced = services.filter(s => s.price).length
  const reviews = testimonialViews(content)
  const has: Record<Need, boolean> = {
    photo: pictures >= 1,
    photos3: pictures >= 3,
    work3: workViews(content).length >= 3,
    reviews2: reviews.length >= 2,
    rating: reviews.some(r => !!r.stars),
    hours: !!b.hours,
    map: !!b.fullAddress,
    prices: priced >= 2 && priced * 2 >= services.length,
    services3: services.length >= 3,
    story: !!(business.about ?? '').trim() || !!content.words?.story_text,
    numbers2: statViews(content).length >= 2,
  }
  return (Object.keys(has) as Need[]).filter(k => has[k])
}

/** How many questions the page would show (a questions section draws only with one). */
export const questionsOf = (content: ShowcaseContent) => faqViews(content).length
