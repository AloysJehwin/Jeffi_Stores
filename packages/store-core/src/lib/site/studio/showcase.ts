import { isPageKey, type PageKey } from '@jeffi/site-blocks'
import { pictureFor, searchTerms } from '@/lib/ai/stock'
import { SHOWCASE_PAGE_KEY, type ShowcaseBusiness, type ShowcaseFaq, type ShowcasePagePicture } from '../../showcase/types'
import { cleanStarter, reachText, type SuggestedService } from '../../showcase/starter'
import { askJson, orNull, studioBudgetLeft } from './ai'
import type { StudioBrief } from './types'
import { aBusiness, placeOf, wordsIn } from './place'

// A Showcase's starter services and questions and its mood pictures, from a brief (the page itself comes from the
// ready-made designs: lib/site/themes/showcase); the paid redesign's plan is plan-showcase.ts.

/** The site page a session's page key is laid out as: `store:home` → home, a Showcase's one page → showcase. */
export function studioPageOf(key: string): PageKey | null {
  if (key === SHOWCASE_PAGE_KEY) return 'showcase'
  const page = key.split(':')[1] ?? key
  return isPageKey(page) && page !== 'showcase' ? page : null
}

/**
 * Starter services (or menu highlights) and questions for a business that gave none, written from its brief on the
 * copy model; lib/showcase/starter.ts keeps only what states no fact the owner did not give. Empty when the budget is
 * spent or the answer is unusable. `named` are the services the owner named themselves, which it describes.
 */
export async function showcaseStarter(b: StudioBrief, business: ShowcaseBusiness, named: string[] = []): Promise<{ services: SuggestedService[]; faqs: ShowcaseFaq[] }> {
  if (studioBudgetLeft() <= 0) return { services: [], faqs: [] }
  const services = named.length
    ? `one for each service the owner named, in their order, {"of": its name exactly as given, "title": ${b.language ? "that name in the page's language" : 'the same name'}, "description": one short sentence on what it is}, then others a business of this kind usually offers (at most 6 in all, without "of"), never one of theirs again under another name`
    : '3-6 {"title": 2-5 plain words, "description": one short sentence on what it is}'
  const out = await askJson(
    `You suggest starter content for the one-page website of ${aBusiness(placeOf(b))} whose owner has given little detail; the owner checks and edits it before it matters. Return JSON {"services": [${services}], "faqs": [2-4 {"q": a question their clients often ask, "a": a short answer}]}.
Services are what a business of this kind usually offers (for a café, menu highlights such as coffee or fresh bakes; for a photographer, the kinds of shoots), named plainly.
Never state a fact you were not given: no price, number, duration, year, opening hours, days, address, area, brand, ingredient origin, award, certification, guarantee, delivery, offer or claim of being the best. When an answer depends on such a fact (prices, timings, availability, bookings, delivery), say how to ask instead: ${reachText(business)}.
No quotes, reviews or client names. Write ${wordsIn(b)}, no emoji.`,
    `Business: ${b.storeName}. ${b.summary}
${named.length ? `Services the owner named: ${named.map(n => `"${n}"`).join(', ')}.\n` : ''}What they do: ${b.category}. Clients: ${b.audience || 'not given'}. Words their clients use: ${b.vocabulary.join(', ') || 'none given'}. Voice: ${b.voice}.${b.about ? `\n${b.aboutFrom === 'drafted' ? 'About them, drafted (not their words)' : 'In their words'}: ${b.about.slice(0, 600)}` : ''}`,
    { maxTokens: b.language ? 4000 : 1500, temperature: 0.5, modelHint: 'copy' }
  ).catch(orNull)
  return cleanStarter(out)
}

// Mood pictures: the place, the craft and the setting of a business of this kind, never its work, people or brands.
const SCENES = ['the place and its atmosphere, wide', 'a close detail of the craft: tools, materials and textures', 'the setting where clients enjoy the result, calm and inviting']
/** Searches when the brief has none, per scene. */
const SCENE_SEARCH = ['interior', 'tools', 'table']

/**
 * Up to `max` mood pictures for a Showcase's page (BusinessPicture shows them after the owner's own work photos and
 * never as their work): a stock photo (credited) when one is found, else one made at draft quality while the budget
 * lasts. After the first generation failure the rest are stock only, and it says why.
 */
export async function showcasePictures(b: StudioBrief, max: number): Promise<{ pictures: ShowcasePagePicture[]; error?: string }> {
  const pictures: ShowcasePagePicture[] = []
  const used = new Set<string>()
  const category = searchTerms(b.category || 'local business', 3)
  let error: string | undefined
  for (const [i, scene] of SCENES.slice(0, Math.max(0, max)).entries()) {
    try {
      const p = await pictureFor({
        stock: { queries: [b.stockQueries?.[i] || `${category} ${SCENE_SEARCH[i]}`], shape: 'square', seed: b.seed, used, skipGallery: true, noPeople: true, onTopic: true },
        ai: error
          ? null
          : {
              prompt: `A mood photograph for the website of a ${b.category || 'local business'} in ${placeOf(b).country}: ${scene}. ${b.mood ? `Mood: ${b.mood}. ` : ''}${b.artDirection}. No people's faces, no text, no logos, no brand names, no watermarks.`,
              negativePrompt: 'text, letters, watermark, logo, brand, faces, people, distorted hands',
              width: 1024,
              height: 1024,
              feature: 'homepage_image',
              // The opening picture is the one people judge the site by: standard quality. The rest use the cheapest model.
              quality: i === 0 ? 'standard' : 'draft',
              ref: 'site-studio:showcase-mood',
              skipGallery: true,
            },
        aiAllowed: () => studioBudgetLeft() > 0,
      })
      if (p?.credit) pictures.push({ image: p.url, ...(p.alt ? { alt: p.alt.slice(0, 120) } : {}), credit: p.credit })
      else if (p) pictures.push({ image: p.url, ai: true })
    } catch (err) {
      error = (err as Error)?.message?.slice(0, 400) || 'image generation failed'
    }
  }
  return error ? { pictures, error } : { pictures }
}
