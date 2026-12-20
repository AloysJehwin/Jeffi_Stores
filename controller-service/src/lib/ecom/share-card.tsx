import { readFileSync } from 'node:fs'
import { ImageResponse } from 'next/og'
import { assetPath } from '@/lib/shared/paths'

// The 1200x630 card WhatsApp, Facebook, LinkedIn and X show for a link to ecom. In English on every language's page:
// the renderer can't shape Indian scripts, and the title under the card is in the page's language.

export const SHARE_SIZE = { width: 1200, height: 630 }

const BURGUNDY = '#7b1e3a'
const BURGUNDY_DEEP = '#4a0f20'
const GOLD = '#c9a24e'
const CREAM = '#fbf5ea'
const INK = '#3b1420'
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
// Drawn small from a small file: the renderer's own downscaling leaves the J jagged.
const MARK = () => `data:image/png;base64,${asset('images', 'jeffi-commerce-mark-140.png').toString('base64')}`

const titleSize = (title: string) => (title.length <= 22 ? 78 : title.length <= 34 ? 66 : title.length <= 52 ? 54 : 46)

function Tile({ tint, width }: { tint: string; width: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 138, padding: 10, borderRadius: 14, background: '#ffffff', border: '1px solid #ecdcbf' }}>
      <div style={{ display: 'flex', height: 84, borderRadius: 9, background: tint }} />
      <div style={{ display: 'flex', height: 9, width, marginTop: 11, borderRadius: 5, background: '#d9c9b0' }} />
      <div style={{ display: 'flex', height: 11, width: 50, marginTop: 8, borderRadius: 5, background: BURGUNDY }} />
    </div>
  )
}

/** `title` breaks at each newline. */
export function shareCard({ title, text }: { title: string; text?: string }): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: `linear-gradient(135deg, ${BURGUNDY} 0%, ${BURGUNDY_DEEP} 100%)`, color: CREAM, fontFamily: 'Noto Sans', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', display: 'flex', top: -170, right: -130, width: 560, height: 560, borderRadius: 560, border: `2px solid ${GOLD}`, opacity: 0.35 }} />
        <div style={{ position: 'absolute', display: 'flex', left: 0, bottom: 0, width: 1200, height: 12, background: GOLD }} />
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 740, padding: '56px 0 62px 64px' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={MARK()} width={70} height={70} alt="" style={{ borderRadius: 70, border: `2px solid ${GOLD}` }} />
            <div style={{ display: 'flex', marginLeft: 20, fontSize: 34, fontWeight: 700 }}>Jeffi Commerce</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {title.split('\n').map(line => (
              <div key={line} style={{ display: 'flex', fontSize: titleSize(title), fontWeight: 700, lineHeight: 1.12, letterSpacing: -1 }}>{line}</div>
            ))}
            {text ? <div style={{ display: 'flex', marginTop: 20, fontSize: 30, lineHeight: 1.35, color: '#efdcc4' }}>{text}</div> : null}
          </div>
          <div style={{ display: 'flex' }}>
            {POINTS.map(p => (
              <div key={p} style={{ display: 'flex', marginRight: 12, padding: '9px 18px', borderRadius: 40, border: `1.5px solid ${GOLD}`, fontSize: 22, fontWeight: 700 }}>{p}</div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', right: 56, top: 96, width: 336, padding: 20, borderRadius: 26, background: CREAM, boxShadow: '0 26px 60px rgba(0,0,0,0.4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', fontSize: 22, fontWeight: 700, color: INK }}>Your store</div>
            <div style={{ display: 'flex', height: 26, width: 68, borderRadius: 26, background: BURGUNDY }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18 }}>
            <Tile tint="#f2e4c4" width={96} />
            <Tile tint="#e9c9b1" width={74} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14 }}>
            <Tile tint="#d7dcc4" width={82} />
            <Tile tint="#e6c5cd" width={100} />
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', position: 'absolute', right: 34, bottom: 60, padding: '16px 24px', borderRadius: 20, background: '#ffffff', color: INK, boxShadow: '0 16px 40px rgba(0,0,0,0.35)' }}>
          <div style={{ display: 'flex', width: 16, height: 16, borderRadius: 16, background: '#2f8f5b', marginRight: 14 }} />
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
