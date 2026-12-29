// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

// The home-screen icon: the mark's shapes as an image and the letters as text over it, 180x180, square.

const og = vi.hoisted(() => ({ calls: [] as { el: any; opts: any }[] }))
vi.mock('next/og', () => ({
  ImageResponse: class {
    constructor(el: unknown, opts: unknown) {
      og.calls.push({ el, opts })
    }
  },
}))

import { MARK_SIZE, markImage } from '@showcase/lib/mark-image'

describe('markImage', () => {
  it('draws the letters over the shapes in the theme colours, at 180x180 with the given cache header', () => {
    markImage({ business: { name: 'Latte Cafe' }, theme: { primary: '#336699', accent: '#ff8800' } } as any, 'public, max-age=3600')
    const { el, opts } = og.calls[0]
    expect(opts).toMatchObject({ width: MARK_SIZE, height: MARK_SIZE, headers: { 'Cache-Control': 'public, max-age=3600' } })
    const [shapes, letters] = el.props.children
    const svg = Buffer.from(shapes.props.src.split(',')[1], 'base64').toString()
    expect(svg).toContain('#336699')
    expect(svg).not.toContain('<text')
    expect(svg).not.toContain('rx=')
    expect(letters.props.children).toBe('La')
    expect(letters.props.style.color).toBe('#ffffff')
  })
})
