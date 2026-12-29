import type { StockCredit } from '@/lib/ai/stock-credits'
import { SHOWCASE_LIMITS, isPictureIndex } from './clean'
import type { ShowcaseBusiness, ShowcaseContent } from './types'
import { pictureView, serviceViews, workViews } from './views'

// The places on a Showcase's page that hold a picture from its content, named so the studio's preview can offer to fill
// one: `page:2` (BusinessPicture index 2), `service:0` and `work:0` (the nth one the page shows). Pure.

/** The shapes a picture is searched and made in. */
export const PICTURE_SHAPES = ['wide', 'landscape', 'portrait', 'square'] as const
export type PictureShape = (typeof PICTURE_SHAPES)[number]
export const shapeFrom = (v: unknown): PictureShape => ((PICTURE_SHAPES as readonly unknown[]).includes(v) ? (v as PictureShape) : 'landscape')
/** The shape nearest to a place's width ÷ height. */
export const shapeOfRatio = (r: number): PictureShape => (!(r > 0) ? 'landscape' : r >= 1.5 ? 'wide' : r >= 1.15 ? 'landscape' : r > 0.87 ? 'square' : 'portrait')
/** The same for an aspect as written ("4:3"). */
export function shapeOfAspect(aspect: string | null | undefined): PictureShape {
  const [w, h] = String(aspect ?? '').split(':').map(Number)
  return shapeOfRatio(w / h)
}

/** A picture the owner chose: found, made or uploaded. */
export interface SpotPicture {
  image: string
  alt?: string
  /** A stock photo's photographer and library. */
  credit?: StockCredit | null
}

export interface PictureSpot {
  kind: 'page' | 'service' | 'work'
  index: number
  /** What is there now. */
  image: string | null
  /** What the picture should show: the first search. */
  subject: string
  /** Only the owner's own photo may go here (their work). */
  own: boolean
}

export const spotId = (kind: PictureSpot['kind'], index: number) => `${kind}:${index}`

function parse(id: string): { kind: PictureSpot['kind']; index: number } | null {
  const m = /^(page|service|work):(\d{1,2})$/.exec(id)
  return m ? { kind: m[1] as PictureSpot['kind'], index: Number(m[2]) } : null
}

/** The nth item a list shows (`shown`), as its place in the list. */
function placeOf<T>(list: T[] | undefined, shown: (x: T) => boolean, n: number): number {
  let seen = -1
  return (list ?? []).findIndex(x => shown(x) && ++seen === n)
}
const titled = (s: { title?: string }) => !!s?.title?.trim()
const pictured = (p: { image?: string | null }) => !!p?.image

/** What the business does, for a first search when a place says nothing itself. */
export const businessSubject = (b: Pick<ShowcaseBusiness, 'name' | 'profession'>, c: Pick<ShowcaseContent, 'services'>) =>
  b.profession?.trim() || c.services?.find(titled)?.title.trim() || b.name?.trim() || ''

export function pictureSpot(b: Pick<ShowcaseBusiness, 'name' | 'profession'>, c: ShowcaseContent, id: string): PictureSpot | null {
  const at = parse(id)
  if (!at) return null
  if (at.kind === 'service') {
    const s = serviceViews(c)[at.index]
    return s ? { ...at, image: s.image, subject: s.title, own: false } : null
  }
  if (at.kind === 'work') {
    const w = workViews(c)[at.index]
    return w ? { ...at, image: w.image, subject: w.title, own: true } : null
  }
  if (!isPictureIndex(at.index)) return null
  return { ...at, image: pictureView({ name: b.name ?? '' }, c, at.index).image, subject: businessSubject(b, c), own: false }
}

/**
 * The content with a picture put in a place; the others stay where they are. A place showing one of the page's own
 * pictures has it swapped; a blank one, or one showing a work photo, gets a picture of its own (`at`) and the work
 * photo stays in the work list.
 */
export function withPicture(c: ShowcaseContent, id: string, pic: SpotPicture): ShowcaseContent {
  const at = parse(id)
  if (!at) return c
  const credit = pic.credit ?? undefined
  if (at.kind === 'service') {
    const i = placeOf(c.services, titled, at.index)
    return i < 0 ? c : { ...c, services: c.services.map((s, j) => (j === i ? { ...s, image: pic.image, credit } : s)) }
  }
  if (at.kind === 'work') {
    const i = placeOf(c.work, pictured, at.index)
    return i < 0 ? c : { ...c, work: c.work.map((w, j) => (j === i ? { ...w, image: pic.image } : w)) }
  }
  if (!isPictureIndex(at.index)) return c
  const list = c.pictures ?? []
  const next = { image: pic.image, alt: pic.alt ?? '', ...(credit ? { credit } : {}) }
  const fixed = list.findIndex(p => p.at === at.index && pictured(p))
  const here = fixed >= 0 ? fixed : at.index < workViews(c).length ? -1 : placeOf(list, p => pictured(p) && p.at === undefined, at.index - workViews(c).length)
  if (here >= 0) return { ...c, pictures: list.map((p, j) => (j === here ? { ...next, ...(p.at === undefined ? {} : { at: p.at }) } : p)) }
  const out = [...list, { ...next, at: at.index }]
  // Over the limit, the last one without a place goes: with work photos before it, the page never reached it.
  while (out.length > SHOWCASE_LIMITS.pictures) {
    const drop = out.findLastIndex(p => p.at === undefined)
    if (drop < 0) break
    out.splice(drop, 1)
  }
  return { ...c, pictures: out }
}
