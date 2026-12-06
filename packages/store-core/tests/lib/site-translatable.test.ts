import { describe, it, expect } from 'vitest'
import type { Block, CodeNode, PageDoc } from '@jeffi/site-blocks'
import {
  collect,
  fieldKey,
  htmlToRich,
  inPlace,
  isTranslatable,
  replaceFrom,
  richToHtml,
  walkDoc,
  walkPageMeta,
  walkPolicy,
  walkSectionRow,
  walkStoreTexts,
} from '@/lib/site/translatable'

const block = (id: string, type: string, props: Record<string, unknown>, children?: Record<string, string[]>): Block => ({ id, type, v: 1, props, ...(children ? { children } : {}) })
const doc = (...blocks: Block[]): PageDoc => ({ schemaVersion: 1, blocks: Object.fromEntries(blocks.map(b => [b.id, b])), order: blocks.map(b => b.id) })
const keys = (walk: Parameters<typeof collect>[0]) => collect(walk).map(f => f.key)

describe('isTranslatable', () => {
  it('takes copy and leaves links, emails, tokens and numbers', () => {
    expect(isTranslatable('Fresh picks every week')).toBe(true)
    expect(isTranslatable('नया स्टॉक')).toBe(true)
    for (const v of ['https://x.in', '/products', '#top', 'mailto:a@b.in', 'help@shop.in', 'product_row', 'grid', '1200', '', '  ', null, 4]) {
      expect(isTranslatable(v)).toBe(false)
    }
  })
})

describe('fieldKey', () => {
  it('keeps a short path and hashes a long one, marking html', () => {
    expect(fieldKey('b.a1.heading')).toBe('b.a1.heading')
    const long = `b.${'x'.repeat(70)}`
    expect(fieldKey(long)).toMatch(/^#[0-9a-f]{24}$/)
    expect(fieldKey(long, 'html')).toMatch(/^#~r[0-9a-f]{24}$/)
    expect(fieldKey(long)).toBe(fieldKey(long))
  })

  it('puts a translation in the source whitespace', () => {
    expect(inPlace('  Hello\n', ' नमस्ते ')).toBe('  नमस्ते\n')
  })
})

describe('walkDoc', () => {
  const page = doc(
    block('h1', 'hero', { title: 'Big sale', subtitle: 'Up to 50% off', ctaUrl: '/sale', config: { tabs: [{ label: 'Shoes', slug: 'shoes' }] }, slides: [{ title: 'Monsoon', image_url: '/m.jpg', cta_label: 'Shop' }] }),
    block('t1', 'rich_text', { heading: 'Our story', body: 'We started in Chennai.', align: 'left' }),
    block('f1', 'faq', { heading: 'Questions', items: [{ q: 'Do you ship?', a: 'Yes, across India.' }] }),
    block('c1', 'composed', { label: 'Owner note', tree: { kind: 'stack', children: [{ text: 'Hand made', href: '/about' }] } })
  )

  it('lists the text of every block under stable keys', () => {
    expect(keys(v => walkDoc(page, v))).toEqual([
      'b.h1.title',
      'b.h1.subtitle',
      'b.h1.config.tabs.0.label',
      'b.h1.slides.0.title',
      'b.h1.slides.0.cta_label',
      'b.t1.heading',
      'b.t1.body',
      'b.f1.heading',
      'b.f1.items.0.q',
      'b.f1.items.0.a',
      'b.c1.tree.children.0.text',
    ])
  })

  it('labels each text with its block type, part and item', () => {
    const found = collect(v => walkDoc(page, v))
    expect(found.find(f => f.key === 'b.f1.items.0.q')?.label).toEqual({ group: 'faq', part: 'q', n: 1 })
    expect(found.find(f => f.key === 'b.h1.slides.0.title')?.label).toEqual({ group: 'slide', part: 'title', n: 1 })
  })

  it('puts translations back and keeps links, media and structure', () => {
    const out = walkDoc(page, replaceFrom(new Map([['b.h1.title', 'बड़ी सेल'], ['b.f1.items.0.a', 'हाँ, पूरे भारत में।'], ['b.h1.slides.0.title', 'मानसून']])))
    const hero = out.blocks.h1.props as Record<string, unknown>
    expect(hero.title).toBe('बड़ी सेल')
    expect(hero.ctaUrl).toBe('/sale')
    expect((hero.slides as Record<string, unknown>[])[0]).toEqual({ title: 'मानसून', image_url: '/m.jpg', cta_label: 'Shop' })
    expect((out.blocks.f1.props.items as Record<string, unknown>[])[0]).toEqual({ q: 'Do you ship?', a: 'हाँ, पूरे भारत में।' })
    expect(out.blocks.t1).toBe(page.blocks.t1)
    expect(out.order).toEqual(page.order)
  })

  it('returns the same document when nothing is translated', () => {
    expect(walkDoc(page, () => undefined)).toBe(page)
    expect(walkDoc(page, () => '   ')).toBe(page)
  })

  it('walks nested blocks once', () => {
    const nested = doc(block('cols', 'columns', {}, { left: ['t2'] }))
    nested.blocks.t2 = block('t2', 'rich_text', { heading: 'Inside', body: '' })
    expect(keys(v => walkDoc(nested, v))).toEqual(['b.t2.heading'])
  })

  it('skips the owner-only name of a composed block', () => {
    expect(keys(v => walkDoc(doc(block('c2', 'composed', { label: 'My block' })), v))).toEqual([])
  })
})

describe('code sections', () => {
  const ast: CodeNode = {
    t: 'el', tag: 'div', props: {}, children: [
      { t: 'el', tag: 'h2', id: 'h', props: {}, children: [{ t: 'text', id: 'ht', value: 'Fresh picks' }] },
      {
        t: 'el', tag: 'p', id: 'p', props: {}, children: [
          { t: 'text', value: 'Shop ' },
          { t: 'el', tag: 'a', props: { href: { k: 'lit', v: '/sale' } }, children: [{ t: 'text', value: 'the sale' }] },
        ],
      },
      { t: 'el', tag: 'img', id: 'i', props: { alt: { k: 'lit', v: 'A basket of fruit' }, src: { k: 'lit', v: '/a.jpg' } }, children: [] },
    ],
  }
  const page = doc(block('s1', 'code_section', { label: 'Mine', compiled: { ast } }))

  it('lists text nodes, rich paragraphs as html and text attributes', () => {
    const found = collect(v => walkDoc(page, v))
    expect(found.map(f => [f.key, f.kind])).toEqual([
      ['b.s1~t.ht', 'short'],
      ['b.s1~r.p', 'html'],
      ['b.s1~a.i.alt', 'short'],
    ])
    expect(found[1].text).toBe('Shop <a href="/sale">the sale</a>')
  })

  it('puts a translated paragraph back with the source link', () => {
    const out = walkDoc(page, replaceFrom(new Map([['b.s1~r.p', '<a href="/evil">सेल</a> देखें']])))
    const p = ((out.blocks.s1.props.compiled as { ast: CodeNode }).ast as Extract<CodeNode, { t: 'el' }>).children[1] as Extract<CodeNode, { t: 'el' }>
    expect(p.children[0]).toEqual({ t: 'el', tag: 'a', props: { href: { k: 'lit', v: '/sale' } }, children: [{ t: 'text', value: 'सेल' }] })
    expect(p.children[1]).toEqual({ t: 'text', value: ' देखें' })
  })

  it('keeps the source when a translation does not parse back', () => {
    const out = walkDoc(page, replaceFrom(new Map([['b.s1~r.p', '<div>broken</div>']])))
    expect(out).toBe(page)
  })
})

describe('richToHtml / htmlToRich', () => {
  const source: CodeNode[] = [{ t: 'text', value: 'A & B ' }, { t: 'el', tag: 'strong', props: {}, children: [{ t: 'text', value: 'bold' }] }, { t: 'el', tag: 'br', props: {}, children: [] }]

  it('round-trips marks and escapes text', () => {
    const html = richToHtml(source)
    expect(html).toBe('A &amp; B <strong>bold</strong><br>')
    expect(htmlToRich(html, source)).toEqual(source)
  })

  it('refuses unknown tags, unclosed marks and extra links', () => {
    expect(htmlToRich('<script>x</script>', source)).toBeNull()
    expect(htmlToRich('<strong>open', source)).toBeNull()
    expect(htmlToRich('<a href="/x">link</a>', source)).toBeNull()
  })
})

describe('walkSectionRow', () => {
  const row = { id: '7', type: 'category_tabs', title: 'Shop by room', subtitle: null, eyebrow: 'New', cta_label: 'See all', cta_url: '/c', config: { tabs: [{ label: 'Kitchen', slug: 'kitchen' }], layout: 'grid' } }

  it('lists the columns and config copy', () => {
    expect(keys(v => walkSectionRow(row, v))).toEqual(['title', 'eyebrow', 'cta_label', 'config.tabs.0.label'])
  })

  it('replaces only what was translated', () => {
    const out = walkSectionRow(row, replaceFrom(new Map([['config.tabs.0.label', 'रसोई']])))
    expect(out.config).toEqual({ tabs: [{ label: 'रसोई', slug: 'kitchen' }], layout: 'grid' })
    expect(out.title).toBe('Shop by room')
    expect(out.cta_url).toBe('/c')
    expect(walkSectionRow(row, () => undefined)).toBe(row)
  })
})

describe('walkPolicy', () => {
  const policy = {
    slug: 'returns',
    title: 'Returns',
    description: 'How returns work at Acme.',
    lastUpdated: '2026-01-01',
    sections: [
      { heading: 'Window', body: 'Return within 7 days.' },
      { heading: 'Contact', body: ['Write to help@acme.in', 'GSTIN 33ABCDE1234F1Z5'] },
    ],
  }

  it('keys each heading and body line', () => {
    expect(keys(v => walkPolicy(policy, v))).toEqual(['title', 'description', 's.0.heading', 's.0.body', 's.1.heading', 's.1.body.0', 's.1.body.1'])
  })

  it('puts translations back and keeps the rest', () => {
    const out = walkPolicy(policy, replaceFrom(new Map([['s.0.body', '7 दिनों में लौटाएँ।'], ['s.1.body.0', 'help@acme.in पर लिखें']])))
    expect(out.sections[0]).toEqual({ heading: 'Window', body: '7 दिनों में लौटाएँ।' })
    expect(out.sections[1].body).toEqual(['help@acme.in पर लिखें', 'GSTIN 33ABCDE1234F1Z5'])
    expect(out.lastUpdated).toBe('2026-01-01')
    expect(walkPolicy(policy, () => undefined)).toBe(policy)
  })
})

describe('walkPageMeta', () => {
  it('keys the title and SEO text', () => {
    expect(keys(v => walkPageMeta({ title: 'About us', seo: { title: 'About Acme', description: 'Who we are', image: '/og.jpg' } }, v))).toEqual(['title', 'seo.title', 'seo.description'])
    expect(walkPageMeta({ title: null }, () => 'x')).toEqual({ title: null, seo: {} })
  })
})

describe('walkStoreTexts', () => {
  const texts = {
    metaTagline: 'Fresh from the farm',
    metaDescription: 'Organic produce delivered.',
    aboutCopy: 'We grow it ourselves.',
    businessHours: 'Mon to Sat, 9 to 6',
    statsJson: JSON.stringify([{ label: 'Happy customers', value: '10k+' }, { label: '', value: '4.9' }]),
    phone: '+91 98765 43210',
  }

  it('keys the texts and the stat labels only', () => {
    const found = collect(v => walkStoreTexts(texts, v))
    expect(found.map(f => f.key)).toEqual(['meta_tagline', 'meta_description', 'about_copy', 'business_hours', 'stats.0.label'])
    expect(found[4].label).toEqual({ group: 'store', part: 'statLabel', n: 1 })
  })

  it('writes translated stat labels back into the JSON', () => {
    const out = walkStoreTexts(texts, replaceFrom(new Map([['stats.0.label', 'खुश ग्राहक'], ['about_copy', 'हम खुद उगाते हैं।']])))
    expect(JSON.parse(out.statsJson)).toEqual([{ label: 'खुश ग्राहक', value: '10k+' }, { label: '', value: '4.9' }])
    expect(out.aboutCopy).toBe('हम खुद उगाते हैं।')
    expect(out.phone).toBe(texts.phone)
  })

  it('ignores stats that are not a JSON list', () => {
    expect(keys(v => walkStoreTexts({ ...texts, statsJson: '{bad' }, v))).not.toContain('stats.0.label')
    expect(walkStoreTexts(texts, () => undefined)).toBe(texts)
  })
})
