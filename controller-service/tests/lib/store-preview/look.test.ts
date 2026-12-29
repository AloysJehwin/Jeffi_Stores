import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { paletteIssues, parseThemeId } from '@/lib/site/themes/catalog'
import { TRADES } from '@controller/lib/outreach/shops/model'
import { coloursIn, lookTheme, pickLook } from '@controller/lib/store-preview/look'

const readable = (look: ReturnType<typeof pickLook>) => {
  const t = parseThemeId(look.theme)!
  const { theme } = lookTheme(look)!
  return paletteIssues(t.style, { ...t.palette, primary: theme.primary, accent: theme.accent })
}

describe('coloursIn', () => {
  it('reads colour codes and colour words in the order told', () => {
    expect(coloursIn('maroon and gold')).toEqual(['#7b1e3a', '#c9a24e'])
    expect(coloursIn('#7B1E3A, #abc')).toEqual(['#7b1e3a', '#aabbcc'])
    expect(coloursIn('Navy blue / sky blue / blue')).toEqual(['#14315e', '#3b9edb', '#1c64d1'])
  })

  it('takes no part of a word and no white, and nothing from an empty text', () => {
    expect(coloursIn('bored, redish, white, #fff')).toEqual([])
    expect(coloursIn(null)).toEqual([])
  })
})

describe('pickLook', () => {
  it('gives every trade a complete design whose text can be read, always the same one for a shop', () => {
    for (const trade of TRADES)
      for (const colours of [null, 'red and gold', 'yellow', 'white', 'black', '#eeeeee, #111111']) {
        const look = pickLook({ name: 'Made-up Stores', trade, colours })
        expect(readable(look), `${trade} ${colours}`).toEqual([])
        expect(pickLook({ name: 'Made-up Stores', trade, colours })).toEqual(look)
      }
  })

  it('does not dress every shop of a trade alike', () => {
    const names = ['Lakshmi Silks', 'Anand Textiles', 'Star Garments', 'City Fashion', 'Rose Boutique', 'Metro Wear', 'Priya Sarees', 'New Look']
    expect(new Set(names.map(name => pickLook({ name, trade: 'clothes' }).theme)).size).toBeGreaterThan(3)
  })

  it("keeps the shop's own colours, and moves one only as far as its text needs", () => {
    expect(pickLook({ name: 'Anand', trade: 'clothes', colours: '#7b1e3a and #14523c' })).toMatchObject({ primary: '#7b1e3a', accent: '#14523c' })
    const pale = pickLook({ name: 'Anand', trade: 'jewellery', colours: '#f7e7b0' })
    expect(pale.primary).not.toBe('#f7e7b0')
    expect(readable(pale)).toEqual([])
  })

  it('takes the design asked for when it is a complete one, else its own choice', () => {
    expect(pickLook({ name: 'Anand', trade: 'clothes', theme: 'brutalist.cobalt' }).theme).toBe('brutalist.cobalt')
    expect(pickLook({ name: 'Anand', trade: 'clothes', theme: 'nothing.here' }).theme).toMatch(/^(minimalist|glass)\./)
  })

  it('wears its colours over the design it stands for, and knows no unknown design', () => {
    const { style, theme } = lookTheme({ theme: 'minimalist.ocean', primary: '#7b1e3a' })!
    expect([style, theme.primary, theme.accent]).toEqual(['minimalist', '#7b1e3a', parseThemeId('minimalist.ocean')!.palette.accent])
    expect(lookTheme({ theme: 'gone.away' })).toBeNull()
  })
})
