import { describe, it, expect, vi } from 'vitest'
import { cloneElement, createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// A Showcase made from little input is still whole: every ready-made template (and a page written like the live
// "Latte" one) drawn through the live page's own path (planSections + CodeSection over showcaseSiteData) for a
// business with only a name and a phone. The header, opening and contact always draw, every in-page link lands, the
// page has a picture, no typed stand-in poses as a missing fact and no quote shows without a real review. Plus the
// pieces those stand on: the stand-in rows, the lint, the starter content and the cleaning that keeps it.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

// The AI, for the pages planned and written here.
vi.mock('@/lib/site/studio/ai', async original => ({ ...(await original<object>()), studioBudgetLeft: () => 100, chat: vi.fn(), askJson: vi.fn(async () => null) }))

import { SHOWCASE_TEMPLATES } from '@/lib/site/themes/templates/index'
import { checkSection, compileSection, type CompiledSection } from '@/lib/site/code/compile'
import CodeSection, { GUARD_CSS, planSections } from '@/components/visitor/site/code/CodeSection'
import { Resolve } from '@/components/visitor/site/code/interpret'
import { placeholderRows } from '@/lib/site/code/placeholders'
import { LINT, studioLint } from '@/lib/site/studio/lint'
import { askJson, chat } from '@/lib/site/studio/ai'
import { generatePage, regeneratePage, writeOrder } from '@/lib/site/studio/generate'
import { planShowcase, replanShowcase } from '@/lib/site/studio/plan-showcase'
import { showcaseStarter } from '@/lib/site/studio/showcase'
import { templateBrief } from '@/lib/site/themes/template-rules'
import { THEME_PALETTES, themeDirection } from '@/lib/site/themes/catalog'
import type { PlannedPage } from '@/lib/site/studio/types'
import { showcaseSiteData } from '@/lib/showcase/site-data'
import { cleanContent } from '@/lib/showcase/clean'
import { cleanStarter, starterFaqs, starterFill, sameService } from '@/lib/showcase/starter'
import { businessView, pictureView } from '@/lib/showcase/views'
import { emptyShowcaseContent, type ShowcaseBusiness, type ShowcaseContent, type ShowcaseView } from '@/lib/showcase/types'

type Template = { pages?: Record<string, { sections: { label: string; source: string }[] }> }

async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve))
  if (!isValidElement(node)) return node
  if (node.type === Resolve) return resolve(await (node.props as { promise: Promise<ReactNode> }).promise)
  const kids = (node.props as { children?: ReactNode }).children
  if (kids === undefined) return node
  // Children keep their shape: a list stays a list (ItemsLayout maps over it).
  return cloneElement(node, { children: Array.isArray(kids) ? await Promise.all(kids.map(resolve)) : await resolve(kids) } as never)
}

const compiled = new Map<string, Promise<CompiledSection>>()
function compile(source: string): Promise<CompiledSection> {
  if (!compiled.has(source))
    compiled.set(
      source,
      compileSection(source, { page: 'showcase' }).then(r => {
        if (!r.ok) throw new Error(JSON.stringify(r.issues))
        return r.section
      })
    )
  return compiled.get(source)!
}

/** The page as showcase-service draws it, as a document, with which sections drew. */
async function drawPage(sources: string[], view: ShowcaseView, spots = false) {
  const sections = await Promise.all(sources.map(compile))
  const data = showcaseSiteData(view)
  const plan = await planSections(sections, data)
  const parts = await Promise.all(
    sections.map(async (section, i) => {
      const el = await CodeSection({ section, id: `b${i}`, page: 'showcase', data, priority: i === 0, always: plan.always[i], anchors: plan.anchors, spots })
      return el ? renderToStaticMarkup(createElement('div', null, await resolve(el))) : ''
    })
  )
  const root = document.createElement('div')
  root.innerHTML = parts.join('')
  return { root, shown: parts.map(html => html.length > 0) }
}

const BARE: ShowcaseBusiness = { name: 'Latte', phone: '9345820023' }
const bare = (content: ShowcaseContent = emptyShowcaseContent()): ShowcaseView => ({ business: BARE, content, leadEndpoint: '/api/leads' })

const STAND_INS = /in your neighbou?rhood|message us for today|call (us )?for (today|hours|timings)|coming soon|lorem ipsum|address on request|hours on request/i
const PICTURE = 'img, [role="img"], [data-picture-fallback]'

/** Links on the page to a part of it that is not there (#top always lands). */
function deadLinks(root: HTMLElement): string[] {
  return [...root.querySelectorAll('a[href]')]
    .map(a => a.getAttribute('href') ?? '')
    .filter(h => /^\/?#/.test(h))
    .map(h => h.replace(/^\/?#/, ''))
    .filter(id => id.toLowerCase() !== 'top' && !root.querySelector(`[id="${id}"]`))
}

const TEMPLATES = Object.entries(SHOWCASE_TEMPLATES as Record<string, Template>).filter(([, t]) => t.pages?.['showcase:home']?.sections?.length)

describe('a Showcase template with only a name and a phone', () => {
  it('has ready templates to check', () => expect(TEMPLATES.length).toBeGreaterThanOrEqual(2))

  for (const [style, file] of TEMPLATES) {
    const sources = file.pages!['showcase:home'].sections.map(s => s.source)
    it(`${style}: draws its core, links only to what is there, has a picture, no stand-in and no quote`, async () => {
      const { root, shown } = await drawPage(sources, bare())
      // The header, the opening (its h1), the contact form and the footer.
      expect(shown[0], 'header').toBe(true)
      expect(shown[shown.length - 1], 'footer').toBe(true)
      expect(root.querySelector('h1'), 'the opening and its h1').not.toBeNull()
      expect(root.querySelector('form'), 'the enquiry form').not.toBeNull()
      expect(shown.filter(Boolean).length).toBeGreaterThanOrEqual(4)
      expect(root.textContent).toContain('Latte')
      expect(deadLinks(root)).toEqual([])
      expect(root.querySelector(PICTURE), 'a picture or a designed fill').not.toBeNull()
      expect(root.textContent ?? '').not.toMatch(STAND_INS)
      // No reviews: no quote, no reviews section, no stars.
      expect(root.querySelector('blockquote, q')).toBeNull()
      expect(root.querySelector('#reviews')).toBeNull()
      expect(root.querySelector('svg.lucide-star')).toBeNull()
    }, 60_000)

    it(`${style}: a pasted review shows its initials, source and date, and no stars it was not given`, async () => {
      const content = { ...emptyShowcaseContent(), reviews: [{ name: 'Asha Raman', quote: 'Lovely candid photos.', source: 'Google', date: '2 months ago' }] }
      const { root } = await drawPage(sources, bare(content))
      const reviews = root.querySelector('#reviews')
      expect(reviews?.textContent).toContain('Lovely candid photos.')
      expect(reviews?.textContent).toContain('2 months ago')
      expect([...(reviews?.querySelectorAll('span, div') ?? [])].some(e => e.textContent?.trim() === 'AR'), 'the initials').toBe(true)
      expect(reviews?.textContent).not.toContain('★')
      expect(reviews?.querySelector('svg.lucide-star')).toBeNull()
    }, 60_000)

    it(`${style}: a map link that names the place shows it with directions; on a site in Europe it waits for a tap`, async () => {
      const link = 'https://www.google.com/maps/place/Latte/@13.0827,80.2707,17z/data=!3m1!4b1!8m2!3d13.0831!4d80.2712'
      const business = { ...BARE, address: '12 Main Rd', city: 'Chennai', mapUrl: link, mapPin: { from: link, lat: 13.0831, lng: 80.2712 } }
      const view = (country: string) => ({ business, content: emptyShowcaseContent(), leadEndpoint: '/api/leads', country })
      const india = (await drawPage(sources, view('IN'))).root
      expect(india.querySelector('#contact iframe')?.getAttribute('src')).toBe('https://www.google.com/maps?q=13.0831%2C80.2712&z=16&output=embed')
      expect(india.querySelector('#contact a[href^="https://www.google.com/maps/dir/"]')?.textContent).toContain('Directions')
      const europe = (await drawPage(sources, view('DE'))).root
      expect(europe.querySelector('iframe')).toBeNull()
      expect([...europe.querySelectorAll('#contact button')].some(b => b.textContent?.includes('Show the map'))).toBe(true)
      const none = (await drawPage(sources, bare())).root
      expect(none.querySelector('iframe')).toBeNull()
      expect(none.textContent).not.toContain('Show the map')
    }, 60_000)

    it(`${style}: without a logo the top bar and footer draw the mark, two letters of the name, and the bar still links to the top; a logo replaces it`, async () => {
      const { root } = await drawPage(sources, bare())
      const marks = [...root.querySelectorAll('span[aria-hidden="true"] > svg')].filter(m => m.textContent === 'La')
      expect(marks.length).toBeGreaterThanOrEqual(2)
      expect(root.querySelector('a[href="#top"] svg')?.textContent).toBe('La')
      const ids = [...root.querySelectorAll('linearGradient[id^="mark-"]')].map(g => g.id)
      expect(new Set(ids).size).toBe(ids.length)
      const logo = (await drawPage(sources, { ...bare(), business: { ...BARE, logo: 'https://cdn.example.com/logo.png' } })).root
      expect([...logo.querySelectorAll('svg')].some(m => m.textContent === 'La')).toBe(false)
      expect(logo.querySelector('img[src*="logo.png"]')).not.toBeNull()
    }, 60_000)

    it(`${style}: with starter services and questions their sections draw and the links to them stay`, async () => {
      const content = { ...emptyShowcaseContent(), ...starterFill(emptyShowcaseContent(), { services: [{ title: 'Filter coffee', ai: true }, { title: 'Fresh bakes', ai: true }], faqs: [] }, BARE) }
      const { root } = await drawPage(sources, bare(content as ShowcaseContent))
      expect(root.textContent).toContain('Filter coffee')
      expect(root.textContent).toContain('How can I get in touch?')
      expect(root.querySelector('#services')).not.toBeNull()
      expect(root.querySelector('#faq')).not.toBeNull()
      expect(deadLinks(root)).toEqual([])
      expect(root.querySelector('a[href="#services"], a[href="#faq"]')).not.toBeNull()
    }, 60_000)

    it(`${style}: the opening shows the owner's work photo, else a picture made for the page`, async () => {
      const mood = { ...emptyShowcaseContent(), pictures: [{ image: 'https://cdn.example.com/mood.webp', ai: true }] }
      const a = await drawPage(sources, bare(mood))
      expect(a.root.querySelector('img[src*="mood.webp"]')).not.toBeNull()
      const work = { ...mood, work: [{ title: 'A wedding', image: 'https://cdn.example.com/work.webp' }] }
      const b = await drawPage(sources, bare(work))
      expect(b.root.querySelector('h1')?.closest('[data-code-section]')?.querySelector('img[src*="work.webp"]')).not.toBeNull()
    }, 60_000)

    it(`${style}: the editor's preview marks every picture place, the live page none`, async () => {
      const content = { ...emptyShowcaseContent(), services: [{ title: 'Filter coffee' }, { title: 'Bakes', image: 'https://cdn.example.com/bakes.webp' }] }
      const marks = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-pic]')].map(e => `${e.dataset.pic}${e.hasAttribute('data-pic-blank') ? ' blank' : ''}`)
      expect(marks((await drawPage(sources, bare(content))).root)).toEqual([])
      const { root } = await drawPage(sources, bare(content), true)
      expect(marks(root)).toContain('page:0 blank')
      for (const m of marks(root)) expect(m).toMatch(/^(page:[0-5]|service:[01])( blank)?$/)
      const filled = await drawPage(sources, bare({ ...content, pictures: [{ image: 'https://cdn.example.com/mood.webp', at: 0 }] }), true)
      expect(marks(filled.root)).toContain('page:0')
      expect(marks(filled.root)).not.toContain('page:0 blank')
    }, 60_000)

    it(`${style}: every section passes the Showcase lint`, async () => {
      for (const s of file.pages!['showcase:home'].sections) {
        const r = checkSection(s.source, { page: 'showcase' })
        if (!r.ok) throw new Error(`${s.label}: ${JSON.stringify(r.issues)}`)
        const notes = studioLint(r.ast, 'showcase').filter(n => [LINT.showcaseHero, LINT.standIn, LINT.quotes, LINT.anchor].includes(n as never))
        expect(notes, s.label).toEqual([])
      }
    })
  }
})

// A page written as the live Latte one was: a header linking to every section, an opening built on a work picture,
// an hours band with typed stand-ins, a story, sections over empty data, a typed testimonial, contact and footer.
const LATTE = [
  `const NAV = [{ label: 'Our story', href: '#about' }, { label: 'Menu', href: '#services' }, { label: 'The room', href: '#work' }, { label: 'Kind words', href: '#reviews' }, { label: 'Before you come', href: '#faq' }, { label: 'Say hello', href: '#contact' }]
export default function Section() {
  return (
    <header className="px-4 py-3">
      <Business>{b => <Link href="#top" className="font-display">{b.name}</Link>}</Business>
      <ul className="flex gap-4">
        {NAV.map((n, i) => (
          <li key={i}><Link href={n.href} className="text-sm">{n.label}</Link></li>
        ))}
      </ul>
    </header>
  )
}`,
  `export default function Section() {
  return (
    <section className="grid md:grid-cols-2">
      <Business>{b => <h1 className="font-display text-5xl">{b.name}</h1>}</Business>
      <Link href="#services" className="text-sm">See what we pour</Link>
      <Work limit={1}>{w => <Image src={w.image} alt={w.title} aspect="4:5" />}</Work>
    </section>
  )
}`,
  `export default function Section() {
  return (
    <section aria-label="Hours, address and call" className="py-16">
      <Business>
        {b => (
          <div className="grid gap-6 md:grid-cols-3">
            <div className="flex flex-col items-center">
              <Icon name="clock" />
              <h3 className="text-sm">Doors open</h3>
              <p className="text-base">{b.hours || "Message us for today’s hours"}</p>
              <p className="text-sm italic">The window seat is first come, first served.</p>
            </div>
            <div className="flex flex-col items-center">
              <Icon name="map-pin" />
              <h3 className="text-sm">Find us</h3>
              <address className="text-base">{b.fullAddress ? b.fullAddress : "In your neighbourhood"}</address>
            </div>
            <div className="flex flex-col items-center">
              <Icon name="phone" />
              <h3 className="text-sm">Ring the bar</h3>
              <p className="text-base">{b.phone}</p>
              {b.phoneUrl && <Link href={b.phoneUrl} className="text-sm">Tap to call</Link>}
            </div>
          </div>
        )}
      </Business>
    </section>
  )
}`,
  `export default function Section() {
  return (
    <section id="about" className="py-16">
      <Business>{b => (<div><h2 className="text-3xl">Our story</h2><p className="text-base">{b.about || b.tagline}</p></div>)}</Business>
      <Link href="#work" className="text-sm">Step inside the room</Link>
    </section>
  )
}`,
  `export default function Section() {
  return (
    <section id="services" className="py-16">
      <h2 className="text-3xl">The menu</h2>
      <Services />
    </section>
  )
}`,
  `export default function Section() {
  return (
    <section id="work" className="py-16">
      <h2 className="text-3xl">The room</h2>
      <Work />
    </section>
  )
}`,
  `export default function Section() {
  return (
    <section id="reviews" className="py-16">
      <h2 className="text-3xl">Kind words</h2>
      <figure className="p-6"><blockquote className="text-base">The best flat white in town.</blockquote><figcaption className="text-sm">Priya S.</figcaption></figure>
      <Testimonials />
    </section>
  )
}`,
  `export default function Section() {
  return (
    <section id="faq" className="py-16">
      <h2 className="text-3xl">Before you come</h2>
      <Faqs />
    </section>
  )
}`,
  `export default function Section() {
  return (
    <section id="contact" className="py-16">
      <h2 className="text-3xl">Say hello</h2>
      <LeadForm />
    </section>
  )
}`,
  `export default function Section() {
  return (
    <footer className="py-10">
      <Business>{b => <p className="text-sm">{b.name}, {b.year}</p>}</Business>
      <Link href="#reviews" className="text-sm">Kind words</Link>
      <Link href="#gallery" className="text-sm">Gallery</Link>
      <Link href="#top" className="text-sm">Back to the top</Link>
    </footer>
  )
}`,
]

describe('a page like the live Latte one, drawn again', () => {
  it('keeps its opening, drops links to sections that draw nothing, hides the stand-in rows and the typed quote', async () => {
    const { root, shown } = await drawPage(LATTE, bare())
    expect(shown).toEqual([true, true, true, true, false, false, false, false, true, true])
    expect(root.querySelector('h1')?.textContent).toBe('Latte')
    expect(deadLinks(root)).toEqual([])
    const hrefs = [...root.querySelectorAll('a')].map(a => a.getAttribute('href'))
    expect(hrefs).toEqual(expect.arrayContaining(['#top', '#about', '#contact', 'tel:+919345820023']))
    for (const gone of ['#services', '#work', '#reviews', '#faq', '#gallery']) expect(hrefs, gone).not.toContain(gone)
    // The emptied menu items go with their links.
    expect(root.querySelectorAll('header li').length).toBe(2)
    expect(root.textContent ?? '').not.toMatch(STAND_INS)
    expect(root.textContent).not.toContain('Doors open')
    expect(root.textContent).not.toContain('Find us')
    expect(root.textContent).toContain('Ring the bar')
    expect(root.querySelector('blockquote')).toBeNull()
    expect(root.textContent).not.toContain('Priya')
  }, 60_000)

  it('keeps the opening when the header sets the name in an h1 too', async () => {
    const header = `export default function Section() { return (<header><Business>{b => <h1 className="text-xl">{b.name}</h1>}</Business></header>) }`
    const sections = await Promise.all([header, LATTE[1], LATTE[4]].map(compile))
    expect((await planSections(sections, showcaseSiteData(bare()))).always).toEqual([true, true, false])
    // No h1 anywhere: the section after the header opens the page when it introduces the business.
    const hero = `export default function Section() { return (<section><Business>{b => <h2 className="text-5xl">{b.name}</h2>}</Business><Work limit={1} /></section>) }`
    const noH1 = await Promise.all([LATTE[0], hero, LATTE[4]].map(compile))
    expect((await planSections(noH1, showcaseSiteData(bare()))).always).toEqual([true, true, false])
  })

  it('shows the details and the sections once the business has them', async () => {
    const content: ShowcaseContent = {
      ...emptyShowcaseContent(),
      services: [{ title: 'Filter coffee' }],
      reviews: [{ name: 'Anu', quote: 'Lovely mornings here.' }],
      faqs: [{ q: 'Do you have Wi-Fi?', a: 'Yes.' }],
    }
    const view: ShowcaseView = { business: { ...BARE, hours: 'Daily 8–8', address: '12 Beach Road', city: 'Chennai' }, content, leadEndpoint: '/api/leads' }
    const { root, shown } = await drawPage(LATTE, view)
    expect(shown).toEqual([true, true, true, true, true, false, true, true, true, true])
    expect(root.textContent).toContain('Daily 8–8')
    expect(root.textContent).toContain('12 Beach Road')
    expect(root.textContent).toContain('Lovely mornings here.')
    // A grid's testimonial fills its cell: the slide width is the carousel's only.
    expect(root.querySelector('#reviews [class*="w-[85%]"]')).toBeNull()
    expect(root.querySelector('a[href="#services"]')).not.toBeNull()
    expect(root.querySelector('a[href="#faq"]')).not.toBeNull()
    expect(deadLinks(root)).toEqual([])
  }, 60_000)
})

describe('a column that fades in', () => {
  const section = (left: string, right: string) => `export default function Section() {
    return (<section><div className="grid grid-cols-1 lg:grid-cols-12">${left}${right}</div></section>)
  }`
  const column = (cls: string, words: string) => `<div className="${cls}"><p>${words}</p></div>`
  const wrapperOf = (root: HTMLElement, words: string) => [...root.querySelectorAll('p')].find(p => p.textContent === words)!.parentElement!.parentElement!

  it('keeps its width: the wrapper takes the column over, with the mark its styles need', async () => {
    const { root } = await drawPage([section(`<Reveal>${column('min-w-0 rounded-xl md:order-2 lg:col-span-7', 'One')}</Reveal>`, `<Reveal className="lg:col-span-5">${column('lg:col-span-6', 'Two')}</Reveal>`)], bare())
    const one = wrapperOf(root, 'One').className.split(' ')
    expect(one).toEqual(['min-w-0', 'md:order-2', 'lg:col-span-7', expect.stringMatching(/^cs-/)])
    // Its own column wins over the one inside.
    expect(wrapperOf(root, 'Two').className).toMatch(/^lg:col-span-5 cs-/)
  }, 60_000)

  it('leaves a wrapper around several elements, or one that names no place, as it is', async () => {
    const { root } = await drawPage([section(`<Reveal>${column('lg:col-span-6', 'One')}${column('lg:col-span-6', 'Three')}</Reveal>`, `<Reveal>${column('rounded-xl p-4', 'Two')}</Reveal>`)], bare())
    expect(wrapperOf(root, 'One').className).toBe('')
    expect(wrapperOf(root, 'Two').className).toBe('')
  }, 60_000)
})

describe('text left in one of a grid\'s many columns', () => {
  const words = 'Fresh halwa made every morning'
  const notes = (jsx: string, cols = 'grid grid-cols-1 lg:grid-cols-12') => {
    const r = checkSection(`export default function S() { return (<section><div className="${cols}">${jsx}</div></section>) }`, { page: 'showcase' })
    if (!r.ok) throw new Error(JSON.stringify(r.issues))
    return studioLint(r.ast, 'showcase').filter(n => /single column of a grid/.test(n))
  }

  it('goes back to the writer, naming the words, the width and the class to give', () => {
    expect(notes(`<div><p>${words}</p></div>`)).toEqual([expect.stringMatching(new RegExp(`^"${words}" stands in a single column of a grid of 12 on a 1024px-wide screen, about 83px wide.*lg:col-span-6`))])
    // The column two levels down is not the grid's child, faded in or not.
    expect(notes(`<Reveal><div><div className="lg:col-span-7"><p>${words}</p></div></div></Reveal>`)).toHaveLength(1)
    expect(notes('<div><LeadForm /></div>')).toHaveLength(1)
    expect(notes('<Services className="grid grid-cols-1 lg:grid-cols-12">{s => <div><h3>{s.title}</h3></div>}</Services>', 'max-w-6xl')).toHaveLength(1)
  })

  it('is not seen in a column of its own, in a child placed another way, or in a word or two', () => {
    expect(notes(`<Reveal><div className="lg:col-span-7"><p>${words}</p></div></Reveal>`)).toEqual([])
    expect(notes(`<div className="lg:col-start-2 lg:col-end-9"><p>${words}</p></div>`)).toEqual([])
    expect(notes(`<div className="absolute inset-0"><p>${words}</p></div>`)).toEqual([])
    expect(notes('<Services className="grid grid-cols-1 lg:grid-cols-12" itemClassName="lg:col-span-4">{s => <div><h3>{s.title}</h3></div>}</Services>', 'max-w-6xl')).toEqual([])
    expect(notes('<p>Mon</p><p>Tue</p><p>Wed</p>', 'grid grid-cols-7')).toEqual([])
  })
})

describe('a link that shows only an icon', () => {
  it('keeps the name it was given for screen readers', async () => {
    const { root } = await drawPage([`export default function Section() { return (<header><Link href="/#top" aria-label="Back to the top"><Icon name="arrow-up-right" /></Link></header>) }`], bare())
    expect(root.querySelector('a')?.getAttribute('aria-label')).toBe('Back to the top')
  }, 60_000)
})

describe('stand-ins for a missing detail', () => {
  const rows = (jsx: string) => {
    const r = checkSection(`export default function S() { return ${jsx} }`, { page: 'showcase' })
    if (!r.ok) throw new Error(JSON.stringify(r.issues))
    return [...placeholderRows(r.ast).keys()].map(n => (n as { tag?: string; t: string }).tag ?? (n as { t: string }).t)
  }

  it('takes the small row around the stand-in, never the opening around it', () => {
    expect(rows('<Business>{b => <div><div className="card"><Icon name="clock" /><h3>Hours</h3><p>{b.hours || "Call for hours"}</p></div></div>}</Business>')).toEqual(['div'])
    expect(rows('<Business>{b => <div><h1>{b.name}</h1><p>{b.location || "Serving your neighbourhood"}</p><Link href="#contact">Write</Link></div>}</Business>')).toEqual(['p'])
    expect(rows('<Business>{b => <dl><div><dt>Find us</dt><dd>{b.fullAddress ? b.fullAddress : "Ask us"}</dd></div></dl>}</Business>')).toEqual(['div'])
    expect(rows('<Business>{b => <ul><li>{!b.hours && "Hours on request"}</li></ul>}</Business>')).toEqual(['li'])
  })

  it('leaves a link label, another field and a guarded row alone', () => {
    expect(rows('<Business>{b => b.mapUrl && <Link href={b.mapUrl}>{b.location ? b.location : "Open map"}</Link>}</Business>')).toEqual([])
    expect(rows('<Business>{b => <h1>{b.profession || b.name}</h1>}</Business>')).toEqual([])
    expect(rows('<Business>{b => b.hours && <p>{b.hours}</p>}</Business>')).toEqual([])
  })
})

describe('the Showcase lint', () => {
  const lint = (jsx: string) => {
    const r = checkSection(`export default function S() { return ${jsx} }`, { page: 'showcase' })
    if (!r.ok) throw new Error(JSON.stringify(r.issues))
    return studioLint(r.ast, 'showcase')
  }

  it('asks the opening for BusinessPicture, never only a work picture', () => {
    expect(lint('<section><Business>{b => <h1>{b.name}</h1>}</Business><Work limit={1} /></section>')).toContain(LINT.showcaseHero)
    expect(lint('<section><Business>{b => <h1>{b.name}</h1>}</Business><BusinessPicture aspect="4:5" /></section>')).not.toContain(LINT.showcaseHero)
  })

  it('flags stand-ins, typed quotes and links to sections the page cannot have', () => {
    expect(lint('<section><Business>{b => <p>{b.hours || "Message us for today’s hours"}</p>}</Business></section>')).toContain(LINT.standIn)
    expect(lint('<section><p>In your neighbourhood</p></section>')).toContain(LINT.standIn)
    expect(lint('<section><figure><blockquote>Best coffee in town</blockquote></figure></section>')).toContain(LINT.quotes)
    expect(lint('<section><p>★★★★★ from our guests</p></section>')).toContain(LINT.quotes)
    expect(lint('<section>{[{ name: "Priya", quote: "Lovely" }].map((r, i) => <p key={i}>{r.quote}</p>)}</section>')).toContain(LINT.quotes)
    expect(lint('<nav><Link href="#gallery">Gallery</Link></nav>')).toContain(LINT.anchor)
    expect(lint('<nav>{[{ label: "Gallery", href: "#gallery" }].map((n, i) => <Link key={i} href={n.href}>{n.label}</Link>)}</nav>')).toContain(LINT.anchor)
    expect(lint('<nav><Link href="#services">Menu</Link><a href="#top">Top</a></nav>')).not.toContain(LINT.anchor)
    expect(lint('<section><Business>{b => b.hours && <p>{b.hours}</p>}</Business></section>')).toEqual([])
  })
})

describe('the Showcase lint with real facts', () => {
  const FACTS = { rating: 4.6, reviewCount: 312, yearsRunning: 12, city: 'Madurai' }
  const lint = (jsx: string, facts?: typeof FACTS) => {
    const r = checkSection(`export default function S() { return ${jsx} }`, { page: 'showcase' })
    if (!r.ok) throw new Error(JSON.stringify(r.issues))
    return studioLint(r.ast, 'showcase', { facts })
  }

  it('lets the real numbers through exactly as given', () => {
    expect(lint('<section><p>4.6★ on Google</p><p>312 Google reviews</p><p>12+ years in Madurai</p></section>', FACTS)).toEqual([])
    expect(lint('<section><p>Rated 4.6/5 by our guests</p></section>', FACTS)).toEqual([])
  })

  it('still rejects numbers nobody gave', () => {
    expect(lint('<section><p>10 years of trust</p></section>', FACTS)).toContain(LINT.numbers)
    expect(lint('<section><p>500+ happy clients</p></section>', FACTS)).toContain(LINT.numbers)
    expect(lint('<section><p>5 stars from our guests</p></section>', FACTS)).toContain(LINT.quotes)
    expect(lint('<section><p>★★★★★ from our guests</p></section>', { yearsRunning: 12, city: 'Madurai' } as typeof FACTS)).toContain(LINT.quotes)
  })

  it('rejects the same sentences when there are no facts', () => {
    expect(lint('<section><p>312 Google reviews</p></section>')).toContain(LINT.numbers)
    expect(lint('<section><p>12+ years in Madurai</p></section>')).toContain(LINT.numbers)
  })

  it('does not show a weak figure: a low rating or a handful of reviews is not a fact to state', () => {
    expect(lint('<section><p>3.8★ on Google</p></section>', { rating: 3.8, reviewCount: 4, yearsRunning: 1, city: 'Madurai' })).toContain(LINT.numbers)
  })
})

describe('writing order', () => {
  it('writes the header, opening, contact and footer first and the sections that may stay hidden last', () => {
    const sections = ['Business', 'Business', 'Work', 'Services', 'Testimonials', 'Faqs', 'LeadForm', 'Business'].map((p, i) => ({ id: `s${i}`, label: p, intent: p, layout: '', parts: [p] }))
    expect(writeOrder({ page: 'showcase', sections })).toEqual([0, 1, 6, 7, 3, 5, 2, 4])
    expect(writeOrder({ page: 'home', sections })).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })
})

describe('what every section is guarded against', () => {
  /** The guard's declarations for an element with these classes, inside a section. */
  const guards = (className: string) => {
    const box = document.createElement('div')
    box.setAttribute('data-code-section', 'x')
    const el = box.appendChild(document.createElement('div'))
    el.className = className
    return [...GUARD_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => !sel.startsWith('@') && el.matches(sel)).map(([, , css]) => css).join(';')
  }

  it('paints a tint over the picture it shares a grid cell with, in the order written', () => {
    expect(guards('col-start-1 row-start-1 bg-gradient-to-t from-secondary-900')).toContain('z-index:0')
    expect(guards('lg:col-start-1 lg:row-start-1')).toContain('z-index:0')
    expect(guards('col-span-6 bg-primary-50')).not.toContain('z-index')
  })

  it('ends a full-height card inside its box when a margin moves it down', () => {
    expect(guards('flex h-full flex-col p-3 lg:mt-10')).toContain('height:stretch!important')
    expect(guards('flex h-full flex-col p-3')).not.toContain('height:')
    expect(guards('min-h-full mt-10')).not.toContain('height:')
    expect(guards('lg:h-full mt-10')).not.toContain('height:')
  })
})

describe('a section the AI could not write', () => {
  const brief = templateBrief('minimalist', 'showcase', 1)
  const direction = themeDirection('minimalist', THEME_PALETTES.minimalist[0])
  const planned = (label: string, parts: string[]) => ({ id: label, label, intent: `${label} of the page`, layout: 'a plain band', parts })
  const page = (sections: PlannedPage['sections']): PlannedPage => ({ key: 'showcase', audience: 'store', page: 'showcase', label: 'Your page', optional: false, enabled: true, approach: '', sections, required: ['LeadForm'], minSections: 3 })
  /** The AI writes only the sections named; every other reply holds no code. */
  const writes = (...labels: string[]) =>
    vi.mocked(chat).mockImplementation(async messages =>
      labels.some(l => String(messages[1].content).includes(`, "${l}": `))
        ? '```tsx\nexport default function Section() { return (<section id="about"><Business>{b => <p className="p-4">{b.about}</p>}</Business></section>) }\n```'
        : 'I could not write this one.'
    )
  const build = async (p: PlannedPage) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const doc = await generatePage({ brief, direction, plan: { approach: { id: 'local', name: '', description: '' }, pages: [p], themed: [] } }, p)
    return doc.order.map(id => String(doc.blocks[id].props.label))
  }

  it('is ready-made for the header, the opening, the contact form and the footer, and for a list the page lacks', async () => {
    writes('Our story')
    const all = [planned('Top', ['Business']), planned('Hello', ['Business', 'BusinessPicture']), planned('Our story', ['Business']), planned('What we do', ['Services']), planned('Say hello', ['LeadForm']), planned('End', ['Business'])]
    expect(await build(page(all))).toEqual(['Top bar', 'Welcome and hours', 'Our story', 'What we do', 'Get in touch', 'Footer'])
  }, 60_000)

  it('is left out where nothing ready-made can stand for it, and a page the AI wrote nothing of is refused', async () => {
    const p = page([planned('Top', ['Business']), planned('Hello', ['Business', 'BusinessPicture']), planned('Our story', ['Business']), planned('Say hello', ['LeadForm']), planned('End', ['Business'])])
    writes('Top')
    expect(await build(p)).toEqual(['Top', 'Welcome and hours', 'Get in touch', 'Footer'])
    writes()
    await expect(build(p)).rejects.toThrow('No section could be written')
  }, 60_000)

  it('is planned whole by the same rules the first time and again: header, opening, contact form and footer in their places', async () => {
    const list = (x: string) => ({ label: x, intent: `Shows ${x}`, parts: [x] })
    const story = { label: 'Our story', intent: 'Who they are', parts: ['Business'] }
    const middle = ['Stats', 'Services', 'Work', 'Testimonials', 'Faqs'].map(list)
    const header = { label: 'Masthead', intent: 'The name and links', parts: ['Business', 'Link'] }
    const hero = { label: 'Hello', intent: 'One bold line', parts: ['BusinessPicture'] }
    const footer = { label: 'End', intent: 'The year', parts: ['Business'] }
    const current = await planShowcase(brief)
    const both = async (sections: object[]) => {
      vi.mocked(askJson).mockResolvedValueOnce({ approach: 'local', sections }).mockResolvedValueOnce({ sections })
      const first = (await planShowcase(brief)).pages[0].sections.map(s => s.parts)
      const again = (await replanShowcase(brief, current, current.pages[0])).sections.map(s => s.parts)
      expect(again).toEqual(first)
      return first
    }
    // Only the middle, as a planner told nothing but "make it different" answered.
    const bare = await both([...middle, story, list('LeadForm')])
    expect([bare[0], bare[1], bare[bare.length - 1]]).toEqual([['Business'], ['Business', 'BusinessPicture'], ['Business', 'SocialLinks']])
    // No form planned: one before the footer, never in the header.
    const formless = await both([header, hero, ...middle, footer])
    expect(formless.findIndex(p => p.includes('LeadForm'))).toBe(formless.length - 2)
    // Never over the most a page holds: what stays hidden until there is work or reviews goes first.
    const long = await both([...middle, story, story, story, story, list('LeadForm')])
    expect(long).toHaveLength(10)
    expect(long.flat()).toEqual(expect.arrayContaining(['BusinessPicture', 'Stats', 'Services', 'LeadForm', 'SocialLinks']))
    expect(long.flat().filter(p => p === 'Work' || p === 'Testimonials')).toEqual([])
    // A whole plan stays as it is.
    expect(await both([header, hero, ...middle, list('LeadForm'), footer])).toHaveLength(9)
    const [plan, replan] = vi.mocked(askJson).mock.calls.slice(-2)
    for (const [system] of [plan, replan]) expect(system).toMatch(/Start with the header .* then the opening, which holds <BusinessPicture>, and end with the footer/)
    expect(replan[1]).toContain('The page was: ')
  })

  it('stands on a page designed again too, whatever the second plan left out', async () => {
    const plan = await planShowcase(brief)
    vi.mocked(askJson).mockResolvedValueOnce({ sections: ['Services', 'Work', 'Stats', 'Testimonials', 'Faqs', 'LeadForm'].map(x => ({ label: x, intent: `Shows ${x}`, parts: [x] })).concat({ label: 'Our story', intent: 'Who they are', parts: ['Business', 'Stats'] }) })
    writes('Our story')
    const { page: again, doc } = await regeneratePage({ brief, direction, plan }, plan.pages[0].key)
    const labels = doc.order.map(id => String(doc.blocks[id].props.label))
    expect(again.sections[0].parts).toEqual(['Business'])
    expect(again.sections[1].parts).toContain('BusinessPicture')
    expect(labels).toEqual(expect.arrayContaining(['Our story', 'Get in touch', 'Footer']))
    expect(labels[labels.length - 1]).toBe('Footer')
  }, 60_000)
})

describe('starter content', () => {
  it('answers only with the ways to reach the business it gave', () => {
    const faqs = starterFaqs({ name: 'Latte', phone: '9345820023' })
    expect(faqs.every(f => f.ai)).toBe(true)
    const text = faqs.map(f => f.a).join(' ')
    expect(text).toMatch(/call us/)
    expect(text).not.toMatch(/WhatsApp|email/)
    expect(text).not.toMatch(/\d/)
    expect(starterFaqs({ name: 'Latte', email: 'hi@latte.in', whatsapp: '919345820023' }).map(f => f.a).join(' ')).toMatch(/message us on WhatsApp, email us or leave/)
  })

  it('keeps no suggestion that states a fact the owner did not give', () => {
    const out = cleanStarter({
      services: [
        { title: 'Filter coffee', description: 'Strong South Indian coffee, made to order.' },
        { title: 'Fresh bakes', description: 'Our award-winning croissants since 2015.' },
        { title: 'Combo at ₹199' },
        { title: 'Filter coffee' },
      ],
      faqs: [
        { q: 'Can I book a table for a group?', a: 'Message us on WhatsApp with the day and how many of you are coming, and we will let you know.' },
        { q: 'When are you open?', a: 'Every day from 8 am to 10 pm.' },
        { q: 'Do you deliver?', a: 'Yes, free delivery within 3 km.' },
      ],
    })
    expect(out.services).toEqual([
      { title: 'Filter coffee', description: 'Strong South Indian coffee, made to order.', ai: true },
      { title: 'Fresh bakes', ai: true },
    ])
    expect(out.faqs.map(f => f.q)).toEqual(['Can I book a table for a group?'])
  })

  it('fills only the lists the owner left empty', () => {
    const suggested = { services: [{ title: 'Filter coffee', ai: true }], faqs: [{ q: 'Can I book a table?', a: 'Message us and we will let you know.', ai: true }] }
    const own: ShowcaseContent = { ...emptyShowcaseContent(), services: [{ title: 'Espresso' }] }
    const fill = starterFill(own, suggested, BARE)
    expect(fill.services).toBeUndefined()
    expect(fill.faqs?.map(f => f.q)).toEqual(['Can I book a table?', 'How can I get in touch?', 'Can I ask about something that is not on this page?'])
    expect(starterFill({ ...own, faqs: [{ q: 'Mine?', a: 'Yes.' }] }, suggested, BARE)).toEqual({})
  })

  it('describes a sketch\'s bare titles in their order, and leaves described ones alone', () => {
    const suggested = { services: [{ title: 'Phone accessories', description: 'Cases and chargers that fit.', ai: true }, { title: 'Refurbished iPhones', description: 'Checked before sale.', ai: true }], faqs: [] }
    const sketch: ShowcaseContent = { ...emptyShowcaseContent(), services: [{ title: 'Refurbished iPhones', ai: true }, { title: 'Screen repairs', ai: true }], faqs: [{ q: 'Mine?', a: 'Yes.' }] }
    expect(starterFill(sketch, suggested, BARE).services).toEqual([
      { title: 'Refurbished iPhones', description: 'Checked before sale.', ai: true },
      { title: 'Screen repairs', ai: true },
      { title: 'Phone accessories', description: 'Cases and chargers that fit.', ai: true },
    ])
    const described: ShowcaseContent = { ...sketch, services: [{ title: 'Refurbished iPhones', description: 'Ours.', ai: true }] }
    expect(starterFill(described, suggested, BARE)).toEqual({})
  })

  it('lists nothing the owner named twice, also when the suggestion words it a little differently', () => {
    const suggested = { services: [{ title: 'Tirunelveli Halwa', description: 'Soft wheat halwa in ghee.', ai: true }, { title: 'Mixture', ai: true }], faqs: [] }
    const named: ShowcaseContent = { ...emptyShowcaseContent(), services: [{ title: 'Original Tirunelveli Halwa', ai: true }, { title: 'Halwa boxes', ai: true }], faqs: [{ q: 'Mine?', a: 'Yes.' }] }
    expect(starterFill(named, suggested, BARE).services).toEqual([
      { title: 'Original Tirunelveli Halwa', description: 'Soft wheat halwa in ghee.', ai: true },
      { title: 'Halwa boxes', ai: true },
      { title: 'Mixture', ai: true },
    ])
    expect([sameService('Ghee sweets', 'Milk sweets'), sameService('Halwa', 'Milk halwa'), sameService('Gift boxes', 'Festival gift boxes')]).toEqual([false, false, true])
  })

  it('writes one language on the whole page: names, questions and claims alike', () => {
    const tamil = { ...BARE, language: 'ta' }
    const out = cleanStarter({
      services: [
        { of: 'Original Tirunelveli Halwa', title: 'ஒரிஜினல் திருநெல்வேலி அல்வா', description: 'நெய்யில் செய்த கோதுமை அல்வா.' },
        { title: 'மிக்சர்', description: 'ஊரிலேயே சிறந்த மிக்சர்.' },
      ],
      faqs: [{ q: 'முன்கூட்டியே ஆர்டர் செய்யலாமா?', a: 'WhatsApp-ல் எங்களுக்கு மெசேஜ் பண்ணுங்க.' }],
    })
    const fill = starterFill({ ...emptyShowcaseContent(), services: [{ title: 'Original Tirunelveli Halwa', ai: true }] }, out, tamil)
    expect(fill.services).toEqual([
      { title: 'ஒரிஜினல் திருநெல்வேலி அல்வா', description: 'நெய்யில் செய்த கோதுமை அல்வா.', ai: true },
      { title: 'மிக்சர்', ai: true },
    ])
    expect(fill.faqs?.map(f => f.q)).toEqual(['முன்கூட்டியே ஆர்டர் செய்யலாமா?'])
    // Nothing suggested: no English questions of ours either.
    expect(starterFill(emptyShowcaseContent(), { services: [], faqs: [] }, tamil)).toEqual({})
  })

  it('asks for a description of each service the owner named, in the words of the page', async () => {
    const b = { ...templateBrief('minimalist', 'showcase', 1), language: 'ta' }
    await showcaseStarter(b, { ...BARE, language: 'ta' }, ['Original Tirunelveli Halwa'])
    const [system, user, o] = vi.mocked(askJson).mock.calls.at(-1)!
    expect(system).toMatch(/one for each service the owner named/)
    expect(system).toMatch(/Write every word in Tamil/)
    expect(system).not.toContain('Indian English')
    expect(user).toContain('Services the owner named: "Original Tirunelveli Halwa".')
    expect(o).toMatchObject({ maxTokens: 4000 })
  })

  it('keeps the AI mark and the page pictures through cleaning', () => {
    const c = cleanContent({
      services: [{ title: 'Filter coffee', ai: true }, { title: 'Espresso', ai: 'yes' }],
      faqs: [{ q: 'How can I get in touch?', a: 'Call us.', ai: true }],
      pictures: [{ image: 'https://cdn.example.com/mood.webp', ai: true }, { image: 'http://insecure.example.com/x.jpg' }],
    })
    expect(c.services).toEqual([{ title: 'Filter coffee', ai: true }, { title: 'Espresso' }])
    expect(c.faqs[0].ai).toBe(true)
    expect(c.pictures).toEqual([{ image: 'https://cdn.example.com/mood.webp', ai: true }])
    expect(cleanContent({}).pictures).toBeUndefined()
  })
})

describe('the business as the page reads it', () => {
  it('has a row for each detail it gave and none for the rest', () => {
    expect(businessView(BARE).facts.map(f => f.key)).toEqual(['phone'])
    expect(businessView({ ...BARE, hours: 'Daily 8–8', whatsapp: '919345820023' }).facts.map(f => [f.key, f.href ? 'link' : ''])).toEqual([
      ['hours', ''],
      ['phone', 'link'],
      ['whatsapp', 'link'],
    ])
  })

  it('draws the detail rows from b.facts, one per detail given', async () => {
    const rowsSection = `export default function Section() {
  return (
    <section className="py-10">
      <Business>
        {b => (
          <dl className="grid gap-4">
            {b.facts.map(f => (
              <div key={f.key} className="flex gap-3">
                <Icon name={f.icon} size="sm" />
                <dt className="text-sm">{f.label}</dt>
                <dd className="text-base">{f.href ? <Link href={f.href}>{f.value}</Link> : f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Business>
    </section>
  )
}`
    const { root } = await drawPage([rowsSection], { business: { ...BARE, hours: 'Daily 8–8', whatsapp: '919345820023' }, content: emptyShowcaseContent(), leadEndpoint: null })
    expect([...root.querySelectorAll('dt')].map(d => d.textContent)).toEqual(['Hours', 'Phone', 'WhatsApp'])
    expect(root.querySelector('a[href="https://wa.me/919345820023"]')).not.toBeNull()
    expect(root.querySelectorAll('svg').length).toBe(3)
  })

  it('dials a number written with 91 and no + as +91', () => {
    expect(businessView({ name: 'X', phone: '919876543210' }).phoneUrl).toBe('tel:+919876543210')
    expect(businessView({ name: 'X', phone: '98765 43210' }).phoneUrl).toBe('tel:+919876543210')
    expect(businessView({ name: 'X', phone: '+1 415 555 0100' }).phoneUrl).toBe('tel:+14155550100')
  })

  it("picks the owner's work photos first, then the pictures made for the page, then a designed fill", () => {
    const content: ShowcaseContent = { ...emptyShowcaseContent(), work: [{ title: 'Wedding', image: 'https://cdn.example.com/w.webp' }], pictures: [{ image: 'https://cdn.example.com/m.webp', ai: true }] }
    expect(pictureView(BARE, content, 0)).toEqual({ kind: 'work', image: 'https://cdn.example.com/w.webp', alt: 'Wedding' })
    expect(pictureView(BARE, content, 1)).toMatchObject({ kind: 'mood', image: 'https://cdn.example.com/m.webp' })
    expect(pictureView(BARE, content, 2)).toEqual({ kind: 'none', image: null, alt: 'Latte' })
  })
})

describe('a picture place without a picture', () => {
  const placesSection = `export default function Section() {
  return (
    <section id="places">
      <Services className="grid grid-cols-1 md:grid-cols-3">
        {s => (
          <article>
            <Image src={s.image} alt={s.title} aspect="4:3" />
            <h3>{s.title}</h3>
          </article>
        )}
      </Services>
      <BusinessPicture index={1} aspect="4:5" />
      <Stats className="grid grid-cols-2 md:grid-cols-4">{s => <p>{s.value} {s.label}</p>}</Stats>
    </section>
  )
}`
  const photographer = (stats: ShowcaseContent['stats'] = []): ShowcaseView => ({
    business: { ...BARE, name: 'Lens & Light', profession: 'Wedding photographer' },
    content: { ...emptyShowcaseContent(), services: [{ title: 'Candid shoots' }, { title: 'Albums' }], stats },
    leadEndpoint: null,
  })

  it('draws the trade’s sign on shapes in the site’s colours, never one letter', async () => {
    const { root } = await drawPage([placesSection], photographer())
    const fills = [...root.querySelectorAll('[data-picture-fallback]')]
    expect(fills).toHaveLength(3)
    for (const f of fills) {
      expect(f.querySelector('text'), 'no letter').toBeNull()
      expect(f.querySelector('[class*="fill-primary-200"]'), 'shapes in the theme’s tints').not.toBeNull()
      expect(f.querySelector('svg[class*="lucide-"]'), 'the trade’s sign').not.toBeNull()
    }
    expect(root.querySelector('svg.lucide-camera')).not.toBeNull()
    expect(fills.map(f => f.getAttribute('aria-label'))).toEqual(['Candid shoots', 'Albums', 'Lens & Light'])
  })

  it('leaves no half-empty row and shows a number given twice once', async () => {
    const { root } = await drawPage([placesSection], photographer([{ value: '15+', label: 'Years in business' }, { value: '15 +', label: 'years of trust' }]))
    const classes = (el: Element) => [...el.classList].filter(c => !c.startsWith('cs-'))
    const band = root.querySelector('p')!.parentElement!
    expect(classes(band)).toEqual(['grid', 'grid-cols-1', 'md:grid-cols-1'])
    expect(band.textContent).toBe('15+ Years in business')
    expect(classes(root.querySelector('#places > div')!)).toEqual(['grid', 'grid-cols-1', 'md:grid-cols-2'])
  })

  it('keeps a store’s fill as it was: the initial, no sign', async () => {
    const { ImagePlaceholder } = await import('@/components/visitor/site/code/common/tiles')
    const html = renderToStaticMarkup(createElement(ImagePlaceholder, { label: 'Kurta' }))
    expect(html).toContain('>K</text>')
    expect(html).not.toContain('lucide-')
  })
})

describe('the one-line address', () => {
  it('does not repeat a city or state the address already names', () => {
    expect(businessView({ name: 'A', address: 'Whitefield, Bangalore', city: 'Bangalore', state: 'Karnataka', pincode: '560066' }).fullAddress).toBe('Whitefield, Bangalore, Karnataka 560066')
    expect(businessView({ name: 'A', address: '12 MG Road', city: 'Pune' }).fullAddress).toBe('12 MG Road, Pune')
    expect(businessView({ name: 'A', address: 'Punewadi Lane', city: 'Pune' }).fullAddress).toBe('Punewadi Lane, Pune')
  })
})
