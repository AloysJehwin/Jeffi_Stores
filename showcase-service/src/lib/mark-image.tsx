import { ImageResponse } from 'next/og'
import type { ThemeTokens } from '@jeffi/site-blocks'
import { letterSize, markPaint, markSvg, monogram } from '@/lib/site/monogram'
import { businessView } from '@/lib/showcase/views'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'

// The site's mark (store-core lib/site/monogram.ts) for next/og: the drawing's shapes as an image and the letters as
// text over it, since next/og draws text only from its own fonts. The home-screen icon and the share card's badge.

export const MARK_SIZE = 180

export function markElement(name: string, theme: Partial<ThemeTokens> | null | undefined, size: number, round = false) {
  const letters = monogram(name)
  const paint = markPaint(theme)
  const shapes = `data:image/svg+xml;base64,${Buffer.from(markSvg('', paint, { round, px: size })).toString('base64')}`
  return (
    <div style={{ display: 'flex', position: 'relative', width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shapes} width={size} height={size} alt="" style={{ position: 'absolute', left: 0, top: 0, width: size, height: size }} />
      {letters ? <div style={{ display: 'flex', fontSize: Math.round((letterSize(letters) / 64) * size), fontWeight: 700, lineHeight: 1, color: paint.ink }}>{letters}</div> : null}
    </div>
  )
}

/** The home-screen icon: square, as phones round it themselves. */
export const markImage = (site: ShowcaseSiteRow, cache: string) =>
  new ImageResponse(markElement(businessView(site.business).name, site.theme, MARK_SIZE), { width: MARK_SIZE, height: MARK_SIZE, headers: { 'Cache-Control': cache } })
