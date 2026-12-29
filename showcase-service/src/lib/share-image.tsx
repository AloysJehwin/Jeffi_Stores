import { ImageResponse } from 'next/og'
import { normalizeTheme } from '@jeffi/site-blocks'
import { businessView, pictureViews } from '@/lib/showcase/views'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { markElement } from '@showcase/lib/mark-image'

// The 1200x630 share card (WhatsApp link card, og:image, twitter image) drawn from the business: its name large, what
// it does, where, in the site's own theme colours on a gradient, with the first page picture beside the words when
// there is one, and their logo (else their mark) above the words. Only what the live page shows publicly and, for a draft, only the name, tagline and area: never a
// phone number, email or address line.

export const SHARE_SIZE = { width: 1200, height: 630 }
const PICTURE_MAX_BYTES = 3_000_000
const BADGE = 72

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)]
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`
}
const rgba = (hex: string, a: number) => `rgba(${rgb(hex).join(',')},${a})`

/** The version a share URL carries, so a changed site is fetched again by the apps that cache the card. */
export const shareVersion = (site: Pick<ShowcaseSiteRow, 'updatedAt'>) => String(Date.parse(site.updatedAt) || 0)

/** Name size by length, so a long name still fits in two lines. */
export const nameSize = (name: string) => (name.length <= 14 ? 104 : name.length <= 26 ? 84 : name.length <= 40 ? 66 : 54)

/** The first page picture as a data URL when it is a small JPEG or PNG on https (or this site); else null. Never throws. */
export async function cardPicture(url: string | undefined | null, origin: string): Promise<string | null> {
  if (!url) return null
  try {
    const abs = url.startsWith('/') ? `${origin}${url}` : url
    if (!/^https:\/\//i.test(abs) && !(url.startsWith('/') && origin.startsWith('http'))) return null
    const res = await fetch(abs, { signal: AbortSignal.timeout(3000), redirect: 'error' })
    const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
    if (!res.ok || (type !== 'image/jpeg' && type !== 'image/png')) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return buf.length && buf.length <= PICTURE_MAX_BYTES ? `data:${type};base64,${buf.toString('base64')}` : null
  } catch {
    return null
  }
}

/** The card for the site; `cache` is the Cache-Control of the response (no-store for a preview). */
export async function shareImage(site: ShowcaseSiteRow, origin: string, cache: string): Promise<ImageResponse> {
  const b = businessView(site.business)
  const theme = normalizeTheme(site.theme)
  const [picture, logo] = await Promise.all([cardPicture(pictureViews(site.content).find(p => p.image)?.image, origin), cardPicture(b.logo, origin)])
  // A logo that can't be drawn here leaves the place empty: the mark stands only for a business without one.
  const badge = logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} width={BADGE} height={BADGE} alt="" style={{ width: BADGE, height: BADGE, borderRadius: 16, objectFit: 'contain', background: '#ffffff' }} />
  ) : b.logo ? null : (
    <div style={{ display: 'flex', borderRadius: 18, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.3)' }}>{markElement(b.name, site.theme, BADGE, true)}</div>
  )
  const dark = mix(theme.primary, '#000000', 0.78)
  const end = mix(theme.primary, '#000000', 0.5)
  const name = clip(b.name, 60)
  const what = b.profession && b.tagline && b.tagline.toLowerCase() !== b.profession.toLowerCase() ? [b.profession, clip(b.tagline, 90)] : [clip(b.tagline || b.profession, 90)]
  const where = clip(b.location || b.city, 60)
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: `linear-gradient(135deg, ${dark} 0%, ${end} 100%)`, color: '#ffffff', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: -220, right: picture ? 300 : -120, width: 640, height: 640, borderRadius: 640, background: `radial-gradient(circle, ${rgba(theme.accent, 0.5)} 0%, ${rgba(theme.accent, 0)} 70%)` }} />
        <div style={{ position: 'absolute', left: 0, top: 0, width: 16, height: 630, background: theme.accent }} />
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, padding: '56px 64px 56px 88px' }}>
          {badge || (what[0] && what.length > 1) ? (
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20 }}>
              {badge}
              {what[0] && what.length > 1 ? (
                <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, letterSpacing: 4, textTransform: 'uppercase', color: mix(theme.accent, '#ffffff', 0.45), marginLeft: badge ? 24 : 0 }}>{clip(what[0], 40)}</div>
              ) : null}
            </div>
          ) : null}
          <div style={{ display: 'flex', fontSize: nameSize(name), fontWeight: 800, lineHeight: 1.05, textShadow: '0 2px 12px rgba(0,0,0,0.35)' }}>{name}</div>
          {what[what.length - 1] ? <div style={{ display: 'flex', fontSize: 36, lineHeight: 1.3, marginTop: 28, color: 'rgba(255,255,255,0.88)' }}>{what[what.length - 1]}</div> : null}
          {where ? (
            <div style={{ display: 'flex', alignItems: 'center', marginTop: 40, fontSize: 30, color: 'rgba(255,255,255,0.8)' }}>
              <div style={{ display: 'flex', width: 56, height: 6, borderRadius: 3, background: theme.accent, marginRight: 18 }} />
              {where}
            </div>
          ) : null}
        </div>
        {picture ? (
          <div style={{ display: 'flex', width: 440, height: 630, position: 'relative' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={picture} width={440} height={630} alt="" style={{ width: 440, height: 630, objectFit: 'cover' }} />
            <div style={{ position: 'absolute', left: 0, top: 0, width: 160, height: 630, background: `linear-gradient(90deg, ${end} 0%, ${rgba(theme.primary, 0)} 100%)` }} />
          </div>
        ) : null}
      </div>
    ),
    { ...SHARE_SIZE, headers: { 'Cache-Control': cache } }
  )
}
