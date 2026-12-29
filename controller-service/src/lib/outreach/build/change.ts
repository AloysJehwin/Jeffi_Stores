import { getShowcaseById } from '@/lib/showcase/store'
import { changeSite, type ChangeDone, type ChangeHooks } from '@controller/lib/showcase-builder/change-site'
import { getStudioSession } from '@controller/lib/site-studio/sessions'
import { pushPage } from './run'
import { inOrder } from './site-queue'
import { readBuild, withContact, writeExtra, type Wish } from './state'
import { asWish, tellWish } from './wishes'

// A change asked for on the call, done on the page by the engine the portal uses (showcase-builder/change-site.ts):
// colours, another design, a section, a photo or a detail at once and without AI, a text with one small rewrite, and
// what no ready-made design can do noted on the site. One site's wishes are done one after another in the order
// asked, across pods too (build/site-queue.ts); each is told as started, then applied or failed (build/wishes.ts).

/** `tell`: something does not show yet, or is to be asked, so the agent puts the summary in its own words instead of the "done" line; `changed`: it shows on the page now (all of it unless `tell`), the only result told as done; `error`: why nothing can be changed any more; `changeId`: the wish's id in its change_* events (build/wishes.ts). */
export type ChangeResult = { ok: boolean; summary: string; tell?: boolean; changed?: boolean; error?: string; changeId?: string }

/** How long requestChange waits for a change before saying it is on its way. */
export const CHANGE_WAIT_MS = 15_000

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)
export const SORRY: ChangeResult = { ok: false, summary: "I couldn't make that change just now. Could you say it another way?" }

/** The parts of one request told as one: what was taken off or shown again stands, whatever becomes of the rest. */
export function together(a: ChangeResult | null, b: ChangeResult): ChangeResult {
  if (!a) return b
  const shows = (r: ChangeResult) => !!r.changed
  const plain = [a, b].every(r => r.ok && !r.tell && r.changed)
  return { ok: a.ok || b.ok, summary: `${a.summary} ${b.summary}`, ...(plain ? { changed: true } : { tell: true, changed: shows(a) || shows(b) }) }
}

/** What the agent hears of a change the engine did, or could not do. */
function answer(d: ChangeDone): ChangeResult {
  if (d.ok) return { ok: true, changed: true, summary: `Done. ${d.said}` }
  if (d.noted) return { ok: true, tell: true, summary: "The ready-made designs can't do that, so it is noted with the site for later." }
  if (d.form) return { ok: false, tell: true, summary: 'That is one of their details: save it with addDetails.' }
  return { ok: false, summary: d.said }
}

/** A text the person asked for: another run of the words (a new trade) writes around it. */
async function ownWord(contactId: string, key: string): Promise<void> {
  await withContact(contactId, async (c, tx) => {
    const b = readBuild(c.extra)
    if (!b.ownWords?.includes(key)) await writeExtra(tx, c.id, { build: { ...b, ownWords: [...(b.ownWords ?? []), key] } })
  })
}

async function applyWish(contactId: string, siteId: string, wish: Wish, text: string, saveDetail?: ChangeHooks['saveDetail']): Promise<ChangeResult> {
  let told: Wish | null = null
  try {
    const site = await getShowcaseById(siteId)
    if (!site) {
      await tellWish(contactId, 'change_failed', wish, { reason: 'no site yet' }).catch(() => {})
      return { ok: false, summary: "I haven't started your site yet. Let me do that first." }
    }
    const started = async (what: ChangeDone['what'], label: string) => {
      told = asWish(wish, what, label)
      await tellWish(contactId, 'change_started', told).catch(() => {})
    }
    const r = await changeSite(site, text, 'call', { started, ...(saveDetail ? { saveDetail } : {}) })
    // A live site (still the outreach owner's) takes a page drawn again by publishing again; a text shows at once.
    if (r.site.status === 'live' && r.done.drawn) {
      await pushPage(r.site, await getStudioSession(r.site.ownerId, 'showcase', r.site.id)).catch(err => console.warn(`[outreach-build] live page not updated for ${contactId}: ${errText(err)}`))
    }
    // A text they gave stays theirs, also while the page does not show it yet.
    if (r.done.key) await ownWord(contactId, r.done.key).catch(err => console.warn(`[outreach-build] own text not kept for ${contactId}: ${errText(err)}`))
    const w: Wish = told ?? asWish(wish, r.done.what, r.done.label)
    await tellWish(contactId, r.done.ok ? 'change_applied' : 'change_failed', w, r.done.ok ? undefined : { reason: r.done.said.slice(0, 300), ...(r.done.noted ? { noted: true } : {}) }).catch(() => {})
    return answer(r.done)
  } catch (err) {
    console.warn(`[outreach-build] change failed for ${contactId}: ${errText(err)}`)
    await tellWish(contactId, 'change_failed', told ?? wish, { reason: errText(err) }).catch(() => {})
    return SORRY
  }
}

/** One wish onto the page, after the site's earlier ones; told as on its way when it takes longer than CHANGE_WAIT_MS. */
export async function changePage(contactId: string, siteId: string, wish: Wish, text: string, saveDetail?: ChangeHooks['saveDetail']): Promise<ChangeResult> {
  const work = inOrder(siteId, () => applyWish(contactId, siteId, wish, text, saveDetail)).catch(() => SORRY)
  let timer: ReturnType<typeof setTimeout> | undefined
  const r = await Promise.race([work, new Promise<null>(res => (timer = setTimeout(() => res(null), CHANGE_WAIT_MS)))])
  clearTimeout(timer)
  return r ?? { ok: true, tell: true, summary: "I'm making that change now. It will show on the preview in a few seconds." }
}
