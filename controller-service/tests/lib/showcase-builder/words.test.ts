// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

// The words a visitor reads in a page's code sections, as the page check reads them.

vi.mock('@/lib/site/studio', () => ({ wordy: (s: string) => /\p{L}/u.test(s) && s.trim().length >= 2 }))

import { SHOWCASE_TEMPLATES } from '@/lib/site/themes/templates/index'
import { wordSections } from '@controller/lib/showcase-builder/words'

const sections = (SHOWCASE_TEMPLATES.glass as { pages: Record<string, { sections: { label: string; source: string }[] }> }).pages['showcase:home'].sections
const page = () => ({
  order: sections.map((_, i) => `b${i}`),
  blocks: Object.fromEntries(sections.map((s, i) => [`b${i}`, { id: `b${i}`, type: 'code_section', props: { label: s.label, source: s.source } }])),
})
const story = () => wordSections(page() as never).find(s => s.label === 'Our story')!

describe('the words a page shows', () => {
  it('are the visible words and picture descriptions, never links, pictures or stray symbols', () => {
    const all = wordSections(page() as never).flatMap(s => s.words.map(w => w.value))
    expect(all).toEqual(expect.arrayContaining(['Our story', 'Say hello', 'Opening hours', 'Our work']))
    expect(all.some(v => v.startsWith('#') || v === '/' || v === '©')).toBe(false)
  })

  it('know the value the page puts beside them', () => {
    expect(story().words.find(w => w.value === 'Hello from')).toMatchObject({ after: 'b.name' })
  })
})
