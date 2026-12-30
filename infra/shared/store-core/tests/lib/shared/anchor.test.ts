import { describe, it, expect } from 'vitest'
import { anchorClippedOut, parsePlacement, placeFloating } from '@/lib/shared/anchor'

const vp = { width: 1000, height: 800 }
const menu = { width: 200, height: 150 }
// A 24px "⋯" button near the right edge, mid-screen.
const btn = { top: 300, left: 900, width: 24, height: 24 }

describe('placeFloating', () => {
  it('parses side and alignment', () => {
    expect(parsePlacement('bottom-end')).toEqual({ side: 'bottom', align: 'end' })
    expect(parsePlacement('top')).toEqual({ side: 'top', align: 'center' })
    expect(parsePlacement()).toEqual({ side: 'bottom', align: 'start' })
  })

  it('opens below with the right edges lined up and the gap between', () => {
    const p = placeFloating(btn, menu, vp, { placement: 'bottom-end' })
    expect(p).toMatchObject({ side: 'bottom', top: 328, left: 724 })
    expect(p.left + menu.width).toBe(btn.left + btn.width)
  })

  it('lines up the other edges and opens to the other side in right-to-left text', () => {
    const wide = { top: 300, left: 400, width: 100, height: 24 }
    const p = placeFloating(wide, menu, vp, { placement: 'bottom-start', rtl: true })
    expect(p.left + menu.width).toBe(wide.left + wide.width)
    expect(placeFloating(wide, menu, vp, { placement: 'bottom-end', rtl: true }).left).toBe(wide.left)
    expect(placeFloating(wide, menu, vp, { placement: 'right', rtl: true })).toMatchObject({ side: 'left', left: 400 - 4 - 200 })
    expect(placeFloating(wide, menu, vp, { placement: 'right-end', rtl: true })).toMatchObject({ side: 'left', align: 'end' })
    expect(placeFloating(wide, menu, vp, { placement: 'bottom', rtl: true }).left).toBe(350)
  })

  it('flips above when there is no room below', () => {
    const p = placeFloating({ ...btn, top: 700 }, menu, vp, { placement: 'bottom-end' })
    expect(p.side).toBe('top')
    expect(p.top).toBe(700 - 4 - 150)
  })

  it('stays put without flip, then is slid back on screen', () => {
    const p = placeFloating({ ...btn, top: 700 }, menu, vp, { placement: 'bottom-end', flip: false })
    expect(p.side).toBe('bottom')
    expect(p.top).toBe(800 - 8 - 150)
  })

  it('shifts along the trigger to stay inside the padding', () => {
    const p = placeFloating({ top: 100, left: 980, width: 10, height: 20 }, menu, vp, { placement: 'bottom-start' })
    expect(p.left).toBe(1000 - 8 - 200)
    const q = placeFloating({ top: 100, left: 2, width: 10, height: 20 }, menu, vp, { placement: 'bottom-end' })
    expect(q.left).toBe(8)
  })

  it('reports the room on the chosen side and honours offset', () => {
    const p = placeFloating({ top: 100, left: 100, width: 50, height: 20 }, menu, vp, { placement: 'bottom-start', offset: 6 })
    expect(p.top).toBe(126)
    expect(p.room).toBe(800 - 8 - 120 - 6)
  })

  it('reports no more room than the screen has, however far off it the trigger is', () => {
    expect(placeFloating({ top: 900, left: 100, width: 50, height: 20 }, menu, vp)).toMatchObject({ side: 'top', room: 800 - 16 })
  })

  it('centres and places on the left/right sides', () => {
    expect(placeFloating({ top: 100, left: 400, width: 100, height: 20 }, menu, vp, { placement: 'bottom' }).left).toBe(350)
    const r = placeFloating({ top: 300, left: 100, width: 40, height: 40 }, menu, vp, { placement: 'right-start' })
    expect(r).toMatchObject({ side: 'right', left: 144, top: 300 })
    const l = placeFloating({ top: 300, left: 100, width: 40, height: 40 }, menu, vp, { placement: 'left' })
    expect(l.side).toBe('right')
  })
})

describe('anchorClippedOut', () => {
  const pane = { getBoundingClientRect: () => ({ top: 100, bottom: 500, left: 0, right: 400 }) } as unknown as Element
  it('is false while the trigger shows in its scroll pane, true once scrolled out', () => {
    expect(anchorClippedOut({ top: 480, left: 10, width: 20, height: 40 }, [pane])).toBe(false)
    expect(anchorClippedOut({ top: 60, left: 10, width: 20, height: 40 }, [pane])).toBe(true)
    expect(anchorClippedOut({ top: 520, left: 10, width: 20, height: 20 }, [pane])).toBe(true)
  })
})
