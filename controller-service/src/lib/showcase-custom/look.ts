import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { normalizeTheme, type Block, type PageDoc } from '@jeffi/site-blocks'
import { aiVision } from '@/lib/shared/ai-client'
import { publicMediaHosts } from '@/lib/shared/s3'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { codeFindings, lookPrompt, measuredFindings, mergeFindings, pageSections, readLook, sectionScore, toRepair, type LookFinding, type PageShot } from '@/lib/site/studio/custom-look'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { holdBudget } from './money'
import { move } from './store'
import type { CustomDesign, CustomLook } from './types'

// The look check of a custom design: measured from its code and, with the camera switched on (controller-service/
// look-camera, a browser in its own pod), seen in pictures on a phone and a computer; at most three sections
// repaired, then looked at once more. A repair that leaves its section looking worse goes back.

export const LOOK_FEATURE = 'showcase_custom_look'
const PREVIEW_SECS = 180
const CAMERA_SECS = 60
/** Held from the budget before the AI looks at the pictures (a look is about ₹2 at Claude Sonnet's prices). */
const VISION_HOLD_INR = 4
const MOST_REPAIRS = 3

/** The camera: switched on and set up (its address, and the platform key both tokens come from). */
export const lookBrowserOn = () => process.env.SHOWCASE_LOOK_BROWSER === 'true' && !!process.env.LOOK_CAMERA_URL && !!process.env.SERVICE_AUTH_SECRET

const keyFor = (purpose: 'preview' | 'camera') => {
  const s = process.env.SERVICE_AUTH_SECRET
  return s ? createHmac('sha256', s).update(`jeffi-look-${purpose}-v1`).digest() : null
}

function sign(key: Buffer, claims: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`
}

function claimsOf(key: Buffer, token: string): Record<string, unknown> | null {
  const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(token)
  if (!m) return null
  const want = createHmac('sha256', key).update(m[1]).digest()
  const got = Buffer.from(m[2], 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const c = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'))
    return c && typeof c === 'object' ? c : null
  } catch {
    return null
  }
}

/** Lets the camera open the site's custom design for a few minutes; null without the platform key. */
export function previewToken(siteId: string, now = Date.now()): string | null {
  const key = keyFor('preview')
  return key ? sign(key, { s: siteId, e: Math.floor(now / 1000) + PREVIEW_SECS }) : null
}

export function previewTokenOk(token: string | undefined, siteId: string, now = Date.now()): boolean {
  const key = keyFor('preview')
  const c = key && token ? claimsOf(key, token) : null
  const secs = now / 1000
  return !!c && c.s === siteId && typeof c.e === 'number' && c.e > secs && c.e <= secs + PREVIEW_SECS
}

/** What the camera asks for (look-camera/server.mjs, tokenOk). */
export function cameraToken(now = Date.now()): string | null {
  const key = keyFor('camera')
  return key ? sign(key, { a: 'look-camera', e: Math.floor(now / 1000) + CAMERA_SECS }) : null
}

const ecomOrigin = () => (process.env.NEXT_PUBLIC_ECOM_URL || `https://ecom.${ROOT_DOMAIN}`).replace(/\/$/, '')

export interface Taken {
  shots: PageShot[]
  /** Hosts the page asked for that the camera kept it from. */
  blocked: string[]
}

/** Pictures of the site's custom design as it is saved; null when the camera is off or did not take them. */
export async function takePictures(siteId: string): Promise<Taken | null> {
  if (!lookBrowserOn()) return null
  const token = previewToken(siteId)
  const auth = cameraToken()
  if (!token || !auth) return null
  const allow = await publicMediaHosts().catch(() => [] as string[])
  try {
    const res = await fetch(`${process.env.LOOK_CAMERA_URL!.replace(/\/$/, '')}/shoot`, {
      method: 'POST',
      headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify({ url: `${ecomOrigin()}/look/${siteId}?t=${encodeURIComponent(token)}`, allow }),
      signal: AbortSignal.timeout(90_000),
    })
    const data = (await res.json().catch(() => null)) as { shots?: unknown; blocked?: unknown; ms?: unknown; memoryPeakMb?: unknown } | null
    if (!res.ok || !Array.isArray(data?.shots) || !data.shots.length) {
      console.warn(`[showcase-custom] the camera took no pictures (${res.status})`)
      return null
    }
    const blocked = Array.isArray(data.blocked) ? data.blocked.filter((h): h is string => typeof h === 'string') : []
    // Its pod's highest memory so far, to hold the limit against real pages.
    if (typeof data.memoryPeakMb === 'number') console.info(`[showcase-custom] the camera shot ${data.shots.length} sizes in ${Number(data.ms) || 0} ms; its pod's memory peak so far ${data.memoryPeakMb} MB`)
    return { shots: data.shots as PageShot[], blocked }
  } catch (err) {
    console.warn(`[showcase-custom] the camera did not answer: ${err instanceof Error ? err.message : err}`)
    return null
  }
}

interface Seen {
  findings: LookFinding[]
  pictures: boolean
}

/** One look: the code's findings, and the browser's and the AI's when the pictures could be taken and paid for. */
async function see(page: PageDoc, d: Pick<CustomDesign, 'theme'>, site: Pick<ShowcaseSiteRow, 'id' | 'theme'>): Promise<Seen> {
  const code = codeFindings(page, normalizeTheme(d.theme ?? site.theme ?? null))
  const taken = await takePictures(site.id)
  if (!taken) return { findings: mergeFindings(code), pictures: false }
  const sections = pageSections(page)
  const ids = new Set(sections.map(s => s.id))
  // Pictures without the design's sections are of another page (not found, a sign-in): not looked at.
  if (!taken.shots.every(s => s.measures?.sections?.some(m => ids.has(m.id)))) {
    console.warn('[showcase-custom] the camera did not see the design')
    return { findings: mergeFindings(code), pictures: false }
  }
  const measured = measuredFindings(taken.shots, taken.blocked.length > 0)
  const release = holdBudget(VISION_HOLD_INR)
  if (!release) return { findings: mergeFindings(code, measured), pictures: false }
  try {
    const prompt = lookPrompt(sections, taken.shots, { fontsShown: !taken.blocked.some(host => host === 'fonts.googleapis.com'), measured })
    const r = await aiVision(
      taken.shots.flatMap(s => s.images),
      prompt,
      undefined,
      { feature: LOOK_FEATURE, provider: 'anthropic' }
    )
    if (!r.ok) return { findings: mergeFindings(code, measured), pictures: false }
    return { findings: mergeFindings(code, measured, readLook(r.text, ids)), pictures: true }
  } finally {
    release()
  }
}

const withBlock = (doc: PageDoc, b: Block): PageDoc => ({ ...doc, blocks: { ...doc.blocks, [b.id]: b } })

/** One section repaired from its findings (store-core custom-look.ts repairSection); null when it could not be. */
export type Repair = (block: Block, problems: LookFinding[]) => Promise<Block | null>

/** The look as the owner's page shows it: sections by their labels. */
function lookOf(page: PageDoc, s: Seen, repaired: string[]): CustomLook {
  const labels = new Map(pageSections(page).map(x => [x.id, x.label]))
  const name = (id: string) => labels.get(id) ?? id
  return { checked: s.pictures ? 'pictures' : 'code', findings: s.findings.map(f => ({ ...f, section: name(f.section) })), repaired: repaired.map(name), at: new Date().toISOString() }
}

/** Looks at the design, repairs at most three sections, one after another, and looks once more. */
export async function lookAt(d: CustomDesign, site: ShowcaseSiteRow, repair: Repair): Promise<{ page: PageDoc | null; look: CustomLook }> {
  const page = d.page
  if (!page) throw new Error('the design has no page')
  const first = await see(page, d, site)
  const tried: string[] = []
  let next = page
  for (const id of toRepair(first.findings, MOST_REPAIRS)) {
    const block = next.blocks[id]
    const made = block ? await repair(block, first.findings.filter(f => f.section === id)) : null
    if (!made) continue
    next = withBlock(next, made)
    tried.push(id)
  }
  if (!tried.length) return { page: null, look: lookOf(page, first, []) }
  // The camera draws the design as it is saved.
  const saved = await move(d.id, { from: ['checking'], by: d.workerId ?? 'any', set: { page: next } })
  if (!saved) return { page: next, look: lookOf(next, first, tried) }
  const second = await see(next, d, site)
  const worse = second.pictures === first.pictures ? tried.filter(id => sectionScore(second.findings, id) > sectionScore(first.findings, id)) : []
  const final = worse.reduce((p, id) => withBlock(p, page.blocks[id]), next)
  const findings = mergeFindings(
    second.findings.filter(f => !worse.includes(f.section)),
    first.findings.filter(f => worse.includes(f.section))
  )
  return { page: final, look: lookOf(final, { findings, pictures: second.pictures }, tried.filter(id => !worse.includes(id))) }
}
