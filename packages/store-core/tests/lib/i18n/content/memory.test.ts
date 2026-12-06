import { describe, it, expect } from 'vitest'
import { memoryWant } from '@/lib/i18n/content/memory'
import { sourceHash } from '@/lib/i18n/content/source'

describe('memoryWant', () => {
  it('looks up each translated field with its source hash', () => {
    const want = memoryWant('product', [
      { id: 'p1', values: { name: 'Hammer', description: '' } },
      { id: 'p2', values: { name: 'Hammer', meta_title: 'Buy a hammer' } },
    ])
    expect(want).toEqual({
      ids: ['p1', 'p2', 'p2'],
      fields: ['name', 'name', 'meta_title'],
      hashes: [sourceHash('Hammer'), sourceHash('Hammer'), sourceHash('Buy a hammer')],
    })
  })

  it('takes path fields of site content and skips unknown ones', () => {
    const want = memoryWant('site_page', [{ id: '9', values: { 'b.h1.title': 'Big sale', 'seo.title': 'Ignored', title: 'Home' } }])
    expect(want.fields).toEqual(['b.h1.title', 'title'])
    expect(want.ids).toEqual(['9', '9'])
  })

  it('wants nothing from empty sources', () => {
    expect(memoryWant('category', [])).toEqual({ ids: [], fields: [], hashes: [] })
  })
})
