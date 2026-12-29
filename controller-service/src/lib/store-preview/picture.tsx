import 'server-only'
import { readFileSync } from 'node:fs'
import { ImageResponse } from 'next/og'
import sharp from 'sharp'
import { themeCssVars } from '@jeffi/site-blocks'
import { assetPath } from '@/lib/shared/paths'
import { trustedMediaUrl } from '@/lib/shared/trusted-media'
import { moneyFormat } from '@/lib/site/data/format'
import type { SampleCatalog } from '@/lib/site/data/types'
import { signupRegion } from '@controller/lib/region/tenant-region'
import { lookTheme } from './look'
import { PICTURE_SIZE, type StorePreview } from './model'

// The shop front as a picture: what WhatsApp shows for the link, and what a mail shows of the store. Drawn from the
// preview's name, colours and first products, in the shapes of its design.

const TILES = 4
const TILE = { width: 252, height: 190 }
const FETCH_MS = 4000
const MAX_BYTES = 8_000_000

// The fonts hold Latin, Greek and Cyrillic; the renderer can't shape other scripts and draws empty boxes.
const DRAWN = /^[\u0020-\u024F\u0370-\u04FF\u1E00-\u1EFF\u2010-\u2027\u20A0-\u20BF]+$/
const drawn = (s: string | null | undefined) => (s && DRAWN.test(s) ? s : '')
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const nameSize = (s: string) => (s.length <= 16 ? 76 : s.length <= 26 ? 60 : s.length <= 40 ? 46 : 36)

const fonts = new Map<string, Buffer>()
const font = (file: string) => {
  const data = fonts.get(file) ?? readFileSync(assetPath('fonts', file))
  fonts.set(file, data)
  return data
}

/** A photo as a small JPEG: the renderer reads no WebP. Null when it can't be had in time. */
async function photo(url: string | undefined, size: { width: number; height: number }, fit: 'cover' | 'inside' = 'cover'): Promise<string | null> {
  const from = trustedMediaUrl(url)
  if (!from) return null
  try {
    const res = await fetch(from, { signal: AbortSignal.timeout(FETCH_MS), redirect: 'error' })
    const data = res.ok ? Buffer.from(await res.arrayBuffer()) : null
    if (!data?.length || data.length > MAX_BYTES) return null
    const small = sharp(data).resize(size.width * 2, size.height * 2, { fit, withoutEnlargement: fit === 'inside' })
    // A logo keeps its transparent parts.
    const [type, out] = fit === 'inside' ? ['png', await small.png().toBuffer()] : ['jpeg', await small.jpeg({ quality: 80 }).toBuffer()]
    return `data:image/${type};base64,${out.toString('base64')}`
  } catch {
    return null
  }
}

/** The products on the picture: as the shop orders them, those with a photo first. */
export function pictureProducts(catalog: SampleCatalog): SampleCatalog['products'] {
  const has = (p: SampleCatalog['products'][number]) => (p.images?.[0] ? 0 : 1)
  return [...catalog.products].sort((a, b) => has(a) - has(b)).slice(0, TILES)
}

export async function previewPicture(p: StorePreview): Promise<ImageResponse | null> {
  const look = lookTheme(p.look)
  if (!look) return null
  const vars = themeCssVars(look.theme)
  const shade = (name: string) => `rgb(${String(vars[`--c-${name}`] ?? '120 120 120').split(' ').join(',')})`
  const raw = look.style === 'brutalist'
  const ink = '#141414'
  const quiet = '#5f5f5f'
  const line = raw ? `4px solid ${ink}` : '1px solid #e4e1dc'
  const corner = raw ? 0 : look.style === 'glass' ? 22 : 8
  const onPrimary = String(vars['--on-primary-600'] ?? '#ffffff')
  const say = (s: string) => (raw ? s.toUpperCase() : s)
  const format = moneyFormat(signupRegion({ country: p.country }).currency)

  const name = drawn(p.name) || 'Your online store'
  const city = drawn(p.city)
  const products = pictureProducts(p.catalog)
  const [logo, ...photos] = await Promise.all([photo(p.look.logo, { width: 180, height: 44 }, 'inside'), ...products.map(x => photo(x.images?.[0], TILE))])

  return new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', height: '100%', padding: '10px 34px 0', background: raw ? shade('accent-200') : `linear-gradient(135deg, ${shade('primary-100')} 0%, ${shade('accent-100')} 100%)`, color: ink, fontFamily: 'Noto Sans' }}>
        <div style={{ display: 'flex', flexShrink: 0, height: 34, fontSize: 18, color: quiet }}>{p.ownProducts >= TILES ? 'A preview by Jeffi Commerce' : 'A preview by Jeffi Commerce, with example products'}</div>
        <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0, width: 1132, height: 620, borderRadius: corner, border: line, background: '#ffffff', overflow: 'hidden', ...(raw ? {} : { boxShadow: '0 20px 60px rgba(0,0,0,0.16)' }) }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 74, padding: '0 34px', borderBottom: line }}>
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} height={44} alt="" />
            ) : (
              <div style={{ display: 'flex', fontSize: 27, fontWeight: 700, color: raw ? ink : shade('primary-700') }}>{say(clip(name, 34))}</div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', fontSize: 20, color: quiet }}>
              <div style={{ display: 'flex', marginRight: 30 }}>{say('Shop')}</div>
              <div style={{ display: 'flex', marginRight: 30 }}>{say('About')}</div>
              <div style={{ display: 'flex', marginRight: 30 }}>{say('Contact')}</div>
              <div style={{ display: 'flex', width: 32, height: 32, borderRadius: raw ? 0 : 32, background: shade('primary-600') }} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 176, padding: '0 34px', background: shade('primary-600'), color: onPrimary, borderBottom: raw ? line : 'none' }}>
            <div style={{ display: 'flex', flexDirection: 'column', width: 820 }}>
              <div style={{ display: 'flex', fontSize: nameSize(name), fontWeight: 700, lineHeight: 1.08, letterSpacing: -1 }}>{say(clip(name, 60))}</div>
              {city ? <div style={{ display: 'flex', marginTop: 8, fontSize: 25, opacity: 0.85 }}>{clip(city, 50)}</div> : null}
            </div>
            <div style={{ display: 'flex', padding: '14px 28px', borderRadius: raw ? 0 : look.style === 'glass' ? 40 : 6, border: raw ? line : 'none', background: '#ffffff', color: raw ? ink : shade('primary-700'), fontSize: 24, fontWeight: 700 }}>
              {say('Shop now')}
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-start', padding: '26px 34px 0' }}>
            {products.map((x, i) => (
              <div key={x.slug} style={{ display: 'flex', flexDirection: 'column', width: TILE.width, marginRight: i < products.length - 1 ? 18 : 0, borderRadius: corner, border: line, overflow: 'hidden', background: '#ffffff' }}>
                {photos[i] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photos[i]!} width={TILE.width} height={TILE.height} alt="" style={{ objectFit: 'cover' }} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: TILE.width, height: TILE.height, background: shade(i % 2 ? 'accent-100' : 'primary-100'), color: shade('primary-600'), fontSize: 80, fontWeight: 700 }}>
                    {drawn(x.name).slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', height: 100, padding: '12px 16px 0' }}>
                  <div style={{ display: 'block', width: TILE.width - 34, fontSize: 19, color: quiet, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{drawn(x.name)}</div>
                  <div style={{ display: 'flex', marginTop: 4, fontSize: 25, fontWeight: 700 }}>{drawn(format(x.price).replace(/\u202f/g, ' '))}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    {
      ...PICTURE_SIZE,
      fonts: [
        { name: 'Noto Sans', data: font('NotoSans-Regular.ttf'), weight: 400, style: 'normal' },
        { name: 'Noto Sans', data: font('NotoSans-Bold.ttf'), weight: 700, style: 'normal' },
      ],
      headers: { 'Cache-Control': 'public, max-age=3600' },
    }
  )
}
