import { UI_STYLES, type UiStyleId } from '@/lib/site/studio/ui-styles'
import type { ShowcasePagePicture } from '@/lib/showcase/types'
import type { CustomWishes } from './types'

// What an owner asks of a custom design: what the site should bring them (one sentence is enough), the looks they
// tapped, colours, up to three pages they like (addresses only, read later through the public-only fetch), what must
// and must not be on it, and their own photos (only pictures uploaded to our store). Wishes said on a call
// (showcase_sites.content.wishes, from 'call') fill in the text when a design starts.

export const WISH_LIMITS = { text: 600, must: 400, mustNot: 400, looks: 2, colours: 3, likes: 3, photos: 8, url: 300 } as const

const LOOK_IDS = new Set<string>(UI_STYLES.map(s => s.id))
const HEX = /^#[0-9a-f]{6}$/i

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const list = (v: unknown) => (Array.isArray(v) ? v : [])

export function emptyWishes(): CustomWishes {
  return { text: '', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] }
}

/** An address a visitor's browser could open: https, no login or port in it, a dotted host name. */
export function likedPage(raw: unknown): string | null {
  const s = str(raw, WISH_LIMITS.url)
  if (!s) return null
  let u: URL
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) || /^[\d.]+$/.test(u.hostname)) return null
  u.hash = ''
  return u.toString()
}

/** One of our own pictures: the picture store's address (CLOUDFRONT_URL) or our S3 bucket. */
export function ownPicture(raw: unknown): string | null {
  const s = str(raw, 500)
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const cdn = (() => {
    try {
      return process.env.CLOUDFRONT_URL ? new URL(process.env.CLOUDFRONT_URL).host : null
    } catch {
      return null
    }
  })()
  if (cdn && u.host === cdn) return u.toString()
  return /^[a-z0-9][a-z0-9.-]*\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/i.test(u.host) ? u.toString() : null
}

const uniq = <T,>(xs: (T | null)[], max: number) => [...new Set(xs.filter((x): x is T => x != null && x !== ''))].slice(0, max)

/** The wishes as stored: anything else dropped, each part cut to its limit. */
export function cleanWishes(raw: unknown): CustomWishes {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    text: str(r.text, WISH_LIMITS.text),
    looks: uniq(list(r.looks).map(v => (typeof v === 'string' && LOOK_IDS.has(v) ? v : null)), WISH_LIMITS.looks),
    colours: uniq(list(r.colours).map(v => (typeof v === 'string' && HEX.test(v.trim()) ? v.trim().toLowerCase() : null)), WISH_LIMITS.colours),
    likes: uniq(list(r.likes).map(likedPage), WISH_LIMITS.likes),
    must: str(r.must, WISH_LIMITS.must),
    mustNot: str(r.mustNot, WISH_LIMITS.mustNot),
    photos: uniq(list(r.photos).map(ownPicture), WISH_LIMITS.photos),
  }
}

/** Enough to make a design from: what the site should bring them, in a few words. */
export function wishesReady(w: CustomWishes): boolean {
  return w.text.length >= 3
}

/** The wishes no design met yet, said on calls or in the portal (newest first), as the text a new design starts from. */
export function wishesFromCall(content: unknown): CustomWishes {
  const said = list((content as { wishes?: unknown } | null)?.wishes)
    .map(w => (w && typeof w === 'object' ? (w as { text?: unknown; from?: unknown; at?: unknown }) : null))
    .filter((w): w is { text?: unknown; from?: unknown; at?: unknown } => !!w && (w.from === 'call' || w.from === 'portal') && typeof w.text === 'string' && !!w.text.trim())
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
  let text = ''
  for (const w of said) {
    const next = text ? `${text} ${str(w.text, WISH_LIMITS.text)}` : str(w.text, WISH_LIMITS.text)
    if (next.length > WISH_LIMITS.text) break
    text = next
  }
  return { ...emptyWishes(), text }
}

/** The wishes in words for the AI's brief: only what was said, each part named. */
export function wishesText(w: CustomWishes): string {
  const looks = w.looks.map(id => UI_STYLES.find(s => s.id === id)).filter(Boolean).map(s => `${s!.name} (${s!.blurb})`)
  return [
    w.text && `What the site should bring them: ${w.text}`,
    looks.length && `Looks they picked: ${looks.join('; ')}`,
    w.colours.length && `Colours they want: ${w.colours.join(', ')}`,
    w.must && `Must be on it: ${w.must}`,
    w.mustNot && `Must NOT be on it: ${w.mustNot}`,
    w.photos.length && `They gave ${w.photos.length} photo(s) of their own: use them where photos show their work`,
    w.likes.length && `Pages they like (for feel, never to copy): ${w.likes.map(u => new URL(u).hostname).join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n')
}

/** "This is what we will make": the wishes as the owner confirms them. */
export interface WishesSummary {
  brings: string
  looks: { id: UiStyleId; name: string }[]
  colours: string[]
  likes: string[]
  must: string
  mustNot: string
  photos: number
}

export function summarize(w: CustomWishes): WishesSummary {
  return {
    brings: w.text,
    looks: w.looks.map(id => UI_STYLES.find(s => s.id === id)).filter((s): s is (typeof UI_STYLES)[number] => !!s).map(s => ({ id: s.id, name: s.name })),
    colours: w.colours,
    likes: w.likes.map(u => new URL(u).hostname),
    must: w.must,
    mustNot: w.mustNot,
    photos: w.photos.length,
  }
}

/** The site's pictures with the owner's own photos from the wishes first (each once). */
export function photosFirst(pictures: ShowcasePagePicture[] | undefined, photos: string[]): ShowcasePagePicture[] {
  const have = pictures ?? []
  const added = photos.filter(u => !have.some(p => p.image === u)).map(image => ({ image }))
  return [...added, ...have]
}
