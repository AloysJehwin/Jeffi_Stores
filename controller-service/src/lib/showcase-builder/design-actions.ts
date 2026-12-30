import 'server-only'
import { afterResponse } from '@/lib/shared/after-response'
import { getShowcaseById, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import type { ShowcaseDesignAction, ShowcaseDesignState } from '@/lib/site/themes/showcase'
import type { StudioSession } from '@controller/lib/site-studio/sessions'
import { inOrder, redraw } from '@controller/lib/outreach/build/site-queue'
import { left } from './budget'
import { changeSite, type ChangeDone } from './change-site'
import { AI_MIN_INR, designState, drawDesign, moveSection, recipeFor, recipeOf, setWord, showSection, chooseDesign, chooseSection, type DesignResult } from './design'
import { firstDesign } from './pick'
import { sessionShowcase } from './site'
import { startShowcaseStudio } from './studio'
import { checkTrade } from './trade-check'
import { openTexts, writeWords, wordsWritten } from './write-words'

// What the portal's design step asks (api/(ecom)/ecom/onboard/studio/showcase): one action on the owner's site, the
// new design state back. All but `write` and `change` run at once and without AI; those two ask the site's budget.

export type DesignAnswer = { ok: true; state: ShowcaseDesignState & { done?: ChangeDone } } | { ok: false; status: number; error: string; code?: string }

/** The site's design state as it is now. */
export async function designStateOf(site: ShowcaseSiteRow, session?: StudioSession): Promise<ShowcaseDesignState> {
  const s = session ?? (await startShowcaseStudio(site.ownerId, site))
  const { ownDesigns } = await import('@controller/lib/showcase-custom/own')
  const own = await ownDesigns(site.id).catch(err => {
    console.warn('[showcase design] own designs not read:', (err as Error).message)
    return []
  })
  return { ...designState(site, s, await left(site), own), live: site.status === 'live' }
}

const answer = async (r: DesignResult): Promise<DesignAnswer> => {
  if (!r.ok) return r
  const site = (await getShowcaseById(r.site.id)) ?? r.site
  return { ok: true, state: await designStateOf(site, r.session) }
}

export async function runDesignAction(site: ShowcaseSiteRow, a: ShowcaseDesignAction): Promise<DesignAnswer> {
  switch (a.action) {
    case 'start': {
      const r = await firstDesign(site)
      // Pictures by default, as a call's site gets them: after the answer, the page drawn again as they land.
      if (r.ok && !(r.site.content.pictures ?? []).length) await afterResponse(async () => (await import('@controller/lib/outreach/build/sketch-content')).sitePictures(r.site)?.done)
      return answer(r)
    }
    case 'design':
      return answer(await chooseDesign(site, a.design, { colours: a.colours }))
    case 'section':
      return answer(await chooseSection(site, a.kind, a.version))
    case 'hide':
    case 'show':
      return answer(await showSection(site, a.kind, a.action === 'show'))
    case 'move':
      return answer(await moveSection(site, a.kind, a.by))
    case 'word': {
      const saved = await setWord(site, a.key, a.text, { typed: true })
      return saved ? { ok: true, state: await designStateOf(saved) } : { ok: false, status: 404, error: 'Your site could not be found. Reload the page.' }
    }
    case 'write':
    case 'change':
      // In the site's turn, the call's own: a request sent with another reads the budget after the one before spent.
      return inOrder(site.id, async () => aiAction((await getShowcaseById(site.id)) ?? site, a))
  }
}

async function aiAction(site: ShowcaseSiteRow, a: Extract<ShowcaseDesignAction, { action: 'write' | 'change' }>): Promise<DesignAnswer> {
  if (a.action === 'change') {
    const r = await changeSite(site, a.wish, 'portal')
    return { ok: true, state: { ...(await designStateOf(r.site)), done: r.done } }
  }
  // With every text written nothing is asked of the AI: the page asks first whether to write them again (`fresh`),
  // which keeps the texts the owner typed. The answer says how many texts were written.
  const o = { notes: a.notes, ...(a.fresh ? { fresh: true } : {}) }
  const open = openTexts(site, o)
  if (!open.words.length && !open.more) {
    if (o.fresh) return { ok: true, state: { ...(await designStateOf(site)), wrote: 0 } }
    return { ok: false, status: 409, error: 'Every text is written. Write them again? The texts you typed stay as they are.', code: 'all_written' }
  }
  if ((await left(site)) < AI_MIN_INR) return { ok: false, status: 402, error: 'The AI for this site is used up. Every text can still be changed by hand, for free.', code: 'budget' }
  const first = !wordsWritten(site)
  const r = await writeWords(site, o)
  // The first writing is the build's: checked once against the kind after the answer, as the call's (trade-check.ts).
  if (r.ok && first)
    await afterResponse(async () => {
      const tc = await checkTrade(r.site, { pictures: s => import('@controller/lib/outreach/build/sketch-content').then(m => m.sitePictures(s)) })
      if (tc.fixed.length) await redraw(site.id)
    })
  return r.ok ? { ok: true, state: { ...(await designStateOf(r.site)), wrote: r.written } } : r
}

/** The session as it would look in a design (and colour set), for the preview before the owner picks it. */
export async function designPreviewSession(session: StudioSession, designId: string, colours?: string | null): Promise<StudioSession | null> {
  if (session.product !== 'showcase') return null
  const site = await sessionShowcase(session)
  if (!site) return null
  // As it would be worn: hidden sections and order along, a design worn before in its own colours and versions.
  const recipe = recipeFor(recipeOf(session), designId, colours)
  const drawn = recipe && (await drawDesign(site, recipe, true))
  return drawn ? { ...session, pages: { ...session.pages, [SHOWCASE_PAGE_KEY]: drawn.page }, theme: drawn.theme, direction: drawn.direction } : null
}
