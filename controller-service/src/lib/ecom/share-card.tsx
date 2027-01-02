import { readFileSync } from 'node:fs'
import { ImageResponse } from 'next/og'
import { assetPath } from '@/lib/shared/paths'

// The 1200x630 card WhatsApp, Facebook, LinkedIn and X show for a link to ecom. In English on every language's page:
// the renderer can't shape Indian scripts, and the title under the card is in the page's language.

export const SHARE_SIZE = { width: 1200, height: 630 }

// The colours of ecom.css: the renderer reads no variables.
const PAGE = '#e5e7f6'
const CARD = '#f2f4fd'
const INK = '#1c1c20'
const SOFT = '#43445a'
const POINTS = ['Payments', 'Delivery', 'GST invoices', '9 languages']

const loaded = new Map<string, Buffer>()
const asset = (...p: string[]) => {
  const key = p.join('/')
  const hit = loaded.get(key)
  if (hit) return hit
  const data = readFileSync(assetPath(...p))
  loaded.set(key, data)
  return data
}

export const brandMark = () => asset('images', 'jeffi-commerce-mark.png')

const titleSize = (title: string) => (title.length <= 22 ? 78 : title.length <= 34 ? 66 : title.length <= 52 ? 54 : 46)

function Tile({ tint, width }: { tint: string; width: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 138, padding: 10, borderRadius: 14, background: '#ffffff' }}>
      <div style={{ display: 'flex', height: 84, borderRadius: 9, background: tint }} />
      <div style={{ display: 'flex', height: 9, width, marginTop: 11, borderRadius: 5, background: '#c8cce6' }} />
      <div style={{ display: 'flex', height: 11, width: 50, marginTop: 8, borderRadius: 5, background: INK }} />
    </div>
  )
}

/** `title` breaks at each newline. */
export function shareCard({ title, text }: { title: string; text?: string }): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', backgroundColor: PAGE, backgroundImage: 'radial-gradient(circle at 0% 108%, #ffb3c0 0%, #fbdde6 24%, rgba(229,231,246,0) 48%)', color: INK, fontFamily: 'Noto Sans', position: 'relative', overflow: 'hidden' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 740, padding: '56px 0 62px 64px' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{ display: 'flex', fontSize: 36, fontWeight: 700 }}>Jeffi Commerce</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {title.split('\n').map((line, i) => (
              <div key={line} style={{ display: 'flex', fontSize: titleSize(title), fontWeight: 700, lineHeight: 1.12, letterSpacing: -1 }}>{i ? line : `/ ${line}`}</div>
            ))}
            {text ? <div style={{ display: 'flex', marginTop: 20, fontSize: 30, lineHeight: 1.35, color: SOFT }}>{text}</div> : null}
          </div>
          <div style={{ display: 'flex' }}>
            {POINTS.map(p => (
              <div key={p} style={{ display: 'flex', marginRight: 12, padding: '9px 18px', borderRadius: 40, background: CARD, fontSize: 22, fontWeight: 700 }}>{p}</div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', right: 56, top: 96, width: 336, padding: 20, borderRadius: 26, background: CARD }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', fontSize: 22, fontWeight: 700, color: INK }}>Your store</div>
            <div style={{ display: 'flex', height: 26, width: 68, borderRadius: 26, background: INK }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18 }}>
            <Tile tint="#f6ebc8" width={96} />
            <Tile tint="#f7dbe7" width={74} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14 }}>
            <Tile tint="#cdeadd" width={82} />
            <Tile tint="#d9dcf0" width={100} />
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', position: 'absolute', right: 34, bottom: 60, padding: '16px 24px', borderRadius: 20, background: INK, color: '#ffffff' }}>
          <div style={{ display: 'flex', width: 16, height: 16, borderRadius: 16, background: '#a9dcc3', marginRight: 14 }} />
          <div style={{ display: 'flex', fontSize: 24, fontWeight: 700 }}>New order paid</div>
        </div>
      </div>
    ),
    {
      ...SHARE_SIZE,
      fonts: [
        { name: 'Noto Sans', data: asset('fonts', 'NotoSans-Regular.ttf'), weight: 400, style: 'normal' },
        { name: 'Noto Sans', data: asset('fonts', 'NotoSans-Bold.ttf'), weight: 700, style: 'normal' },
      ],
      headers: { 'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800' },
    }
  )
}
