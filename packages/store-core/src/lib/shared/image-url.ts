import type { SyntheticEvent } from 'react'
import cfg from './image-optimizer.json'

// Storefront photos resized to the width the layout needs and served as WebP. Only hosts next.config.js allows
// (the same JSON) and site-relative files are rewritten; GIFs (animation), SVGs, data:/blob: URLs and other hosts
// pass through untouched. In the shop, remote originals go to its /pic route (lib/shared/pictures.ts), which makes
// each size once and keeps it beside the original. Site-relative files, and every other app (Showcase hosts have an
// ingress of their own that never reaches the shop), keep Next's optimizer (/_next/image). A remote original is taken
// in one spelling only (oneSpelling); any other passes through untouched.

export const IMAGE_WIDTHS: readonly number[] = [...cfg.imageSizes, ...cfg.deviceSizes]
const MAX_WIDTH = IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1]
const HOSTS = cfg.hosts.map(h => new RegExp(`^${h.replace(/\./g, '\\.').replace(/\*/g, '[a-z0-9-]+')}$`, 'i'))
const PASS_THROUGH = /\.(?:gif|svg)$/i
// The qualities next.config.js allows; /pic takes the same.
export const IMAGE_QUALITIES: readonly number[] = [cfg.quality, 75]
const remote = (src: string) => /^https:\/\//i.test(src)
// Read per call: Next inlines it in each app's bundles, tests set it.
const inShop = () => process.env.JEFFI_APP === 'storefront'

// As our uploads write it: https, the host in lower case, no user, port or fragment, the path in its one encoding and
// no query but our own ?v=<digits>. Any other spelling fetches the same file and would make another copy of each size.
function oneSpelling(u: URL, src: string): boolean {
  if (`https://${u.hostname}${u.pathname}${u.search}` !== src || (u.search && !/^\?v=\d{1,16}$/.test(u.search))) return false
  try {
    return encodeURI(decodeURI(u.pathname)) === u.pathname
  } catch {
    return false
  }
}

export function canOptimize(src: string | null | undefined): src is string {
  if (!src) return false
  if (src.startsWith('/'))
    return !src.startsWith('//') && !src.startsWith('/_next/') && !PASS_THROUGH.test(src.split('?')[0])
  let u: URL
  try {
    u = new URL(src)
  } catch {
    return false
  }
  return u.protocol === 'https:' && HOSTS.some(re => re.test(u.hostname)) && !PASS_THROUGH.test(u.pathname) && oneSpelling(u, src)
}

/** The optimizer URL at the smallest allowed width ≥ `width`; `src` itself when it can't be optimized. */
export function optimizedUrl(src: string, width: number): string {
  if (!canOptimize(src)) return src
  const w = IMAGE_WIDTHS.find(x => x >= width) ?? MAX_WIDTH
  if (remote(src) && inShop()) return picturePath(src, w)
  return `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=${cfg.quality}`
}

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): string | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0)))
  } catch {
    return null
  }
}

/** The /pic path of a remote original at an allowed width: the original's URL rides in the path, so the
 * path alone keys every cache in front of it. */
export function picturePath(src: string, width: number, quality = cfg.quality): string {
  return `/pic/w${width}q${quality}/${toBase64Url(src)}.webp`
}

/** What a /pic path asks for, from its two segments; null unless this helper could have written it. */
export function readPicturePath(size: string, file: string): { src: string; width: number; quality: number } | null {
  const m = /^w(\d{1,4})q(\d{1,3})$/.exec(size)
  const f = /^([A-Za-z0-9_-]{8,4096})\.webp$/.exec(file)
  if (!m || !f) return null
  const width = Number(m[1])
  const quality = Number(m[2])
  if (!IMAGE_WIDTHS.includes(width) || !IMAGE_QUALITIES.includes(quality)) return null
  const src = fromBase64Url(f[1])
  return src && remote(src) && canOptimize(src) ? { src, width, quality } : null
}

// A fixed `sizes` like "80px" never needs more than 3x that; anything relative may need every width.
function widthsFor(sizes: string): readonly number[] {
  const px = /^\s*(\d+)px\s*$/.exec(sizes)
  if (!px) return IMAGE_WIDTHS
  const cap = Number(px[1]) * 3
  return IMAGE_WIDTHS.filter((w, i) => w <= cap || IMAGE_WIDTHS[i - 1] < cap)
}

export function srcSetFor(src: string | null | undefined, sizes = '100vw'): string | undefined {
  if (!canOptimize(src)) return undefined
  return widthsFor(sizes)
    .map(w => `${optimizedUrl(src, w)} ${w}w`)
    .join(', ')
}

/**
 * After a failed optimized load, retry the original: drops the img's srcset (the original src stays),
 * restores `data-raw` on its <picture> sources and on an optimized src. False when nothing was left
 * to retry, so the caller can stop waiting.
 */
export function fallBackToOriginal(img: HTMLImageElement): boolean {
  const pic = img.parentElement instanceof HTMLPictureElement ? img.parentElement : null
  const sources = pic
    ? Array.from(pic.querySelectorAll('source')).filter(s => s.dataset.raw && s.srcset !== s.dataset.raw)
    : []
  const raw = img.dataset.raw
  const swap = !!raw && img.getAttribute('src') !== raw
  const hasSet = img.hasAttribute('srcset')
  if (!hasSet && !swap && !sources.length) return false
  for (const s of sources) {
    s.srcset = s.dataset.raw!
    s.removeAttribute('sizes')
  }
  if (hasSet) img.removeAttribute('srcset')
  if (swap) img.src = raw!
  return true
}

/** onError for a client <img>/<picture> built with the helpers below. */
export const onImgError = (e: SyntheticEvent<HTMLImageElement>) => void fallBackToOriginal(e.currentTarget)

// Both return plain props, so server components can use them; client ones add onError={onImgError}.

/** Props for a plain <img> shown at `sizes`: the original src plus an optimized srcset. */
export function responsiveImg(src: string, sizes: string) {
  const srcSet = srcSetFor(src, sizes)
  return srcSet ? { sizes, srcSet, src } : { src }
}

/** A small copy for a blurred backdrop; `data-raw` keeps the original for onImgError. */
export function backdropImg(src: string) {
  const small = optimizedUrl(src, 64)
  return small === src ? { src } : { src: small, 'data-raw': src }
}
