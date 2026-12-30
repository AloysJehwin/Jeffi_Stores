import { describe, expect, it } from 'vitest'
import { designAction, wordsOfVersion } from '@/lib/site/themes/showcase/state'
import { SHOWCASE_VERSION_FILES } from '@/lib/site/themes/showcase/versions/index'

// The design step's requests as the route reads them, and the words a version shows.

describe('designAction', () => {
  it('takes each action with its own fields', () => {
    expect(designAction({ action: 'start' })).toEqual({ action: 'start' })
    expect(designAction({ action: 'design', design: 'glass-local', colours: 'aurora' })).toEqual({ action: 'design', design: 'glass-local', colours: 'aurora' })
    expect(designAction({ action: 'section', kind: 'reviews', version: 'next' })).toEqual({ action: 'section', kind: 'reviews', version: 'next' })
    expect(designAction({ action: 'section', kind: 'reviews', version: 'glass/reviews.single' })).toEqual({ action: 'section', kind: 'reviews', version: 'glass/reviews.single' })
    expect(designAction({ action: 'hide', kind: 'why' })).toEqual({ action: 'hide', kind: 'why' })
    expect(designAction({ action: 'move', kind: 'story', by: -1 })).toEqual({ action: 'move', kind: 'story', by: -1 })
    expect(designAction({ action: 'write' })).toEqual({ action: 'write' })
    expect(designAction({ action: 'write', notes: ' warmer ', fresh: true })).toEqual({ action: 'write', notes: 'warmer', fresh: true })
    expect(designAction({ action: 'write', fresh: 'yes' })).toEqual({ action: 'write' })
    expect(designAction({ action: 'change', wish: '  warmer colours ' })).toEqual({ action: 'change', wish: 'warmer colours' })
  })

  it('cuts a word to its length and turns away what is not an action', () => {
    expect(designAction({ action: 'word', key: 'headline', text: 'x '.repeat(80) })).toMatchObject({ action: 'word', key: 'headline' })
    expect((designAction({ action: 'word', key: 'headline', text: 'word '.repeat(30) }) as { text: string }).text.length).toBeLessThanOrEqual(60)
    for (const bad of [null, 'start', {}, { action: 'word', key: 'nav', text: 'x' }, { action: 'move', kind: 'story', by: 2 }, { action: 'hide', kind: 'shop' }, { action: 'design', design: '../x' }, { action: 'change', wish: ' ' }])
      expect(designAction(bad)).toBeNull()
  })
})

describe('wordsOfVersion', () => {
  it('lists the words a version shows, never labels, nav or reach', () => {
    expect(wordsOfVersion('<h2>{w.services_title}</h2><p>{w.label.call}{w.nav}{w.reach.href}{w.services_lead}{w.services_title}</p>')).toEqual(['services_title', 'services_lead'])
  })

  it('finds words in every opening', () => {
    for (const v of SHOWCASE_VERSION_FILES.flatMap(f => f.versions).filter(v => v.kind === 'opening')) expect(wordsOfVersion(v.source), v.id).toContain('lead')
  })
})
