import { cloneElement, createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { compileSection, type CompiledSection } from '@/lib/site/code/compile'
import CodeSection, { planSections } from '@/components/visitor/site/code/CodeSection'
import { Resolve } from '@/components/visitor/site/code/interpret'
import { showcaseSiteData } from '@/lib/showcase/site-data'
import { businessView } from '@/lib/showcase/views'
import { emptyShowcaseContent, type ShowcaseBusiness, type ShowcaseContent, type ShowcaseView } from '@/lib/showcase/types'

// Ready-made Showcase pages drawn as showcase-service draws them (planSections + CodeSection over showcaseSiteData),
// and five made-up businesses to draw them for: rich, very little, no photo, very long words, and one abroad. The
// tests that use these mock the database and next/link themselves.

export async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve))
  if (!isValidElement(node)) return node
  if (node.type === Resolve) return resolve(await (node.props as { promise: Promise<ReactNode> }).promise)
  const kids = (node.props as { children?: ReactNode }).children
  if (kids === undefined) return node
  return cloneElement(node, { children: Array.isArray(kids) ? await Promise.all(kids.map(resolve)) : await resolve(kids) } as never)
}

const compiled = new Map<string, Promise<CompiledSection>>()
export function compileShowcase(source: string): Promise<CompiledSection> {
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

/** The page as a document, with which sections drew. */
export async function drawPage(sources: string[], view: ShowcaseView) {
  const sections = await Promise.all(sources.map(compileShowcase))
  const data = showcaseSiteData(view)
  const plan = await planSections(sections, data)
  const parts = await Promise.all(
    sections.map(async (section, i) => {
      const el = await CodeSection({ section, id: `b${i}`, page: 'showcase', data, priority: i === 0, always: plan.always[i], anchors: plan.anchors })
      return el ? renderToStaticMarkup(createElement('div', null, await resolve(el))) : ''
    })
  )
  const drawn = (html: string) => Object.assign(document.createElement('div'), { innerHTML: html })
  return { root: drawn(parts.join('')), shown: parts.map(drawn).map(el => !!el.textContent?.trim() || !!el.querySelector('img, form, iframe')) }
}

/** In-page links to a part that is not there (#top always lands). */
export function deadLinks(root: HTMLElement): string[] {
  return [...root.querySelectorAll('a[href]')]
    .map(a => a.getAttribute('href') ?? '')
    .filter(h => /^\/?#/.test(h))
    .map(h => h.replace(/^\/?#/, ''))
    .filter(id => id.toLowerCase() !== 'top' && !root.querySelector(`[id="${id}"]`))
}

/** How often each of the business's facts shows in the page's text: each must show at most once. */
export function factCounts(root: HTMLElement, b: ShowcaseBusiness): Record<string, number> {
  const v = businessView(b)
  const text = root.textContent ?? ''
  const count = (s: string) => (s ? text.split(s).length - 1 : 0)
  return { phone: count(v.phone), email: count(v.email), address: count(v.fullAddress), hours: count(v.hours) }
}

/** Sentences of more than 30 characters a reader meets twice, but the name (a running strip's copies are hidden). */
export function saidTwice(root: HTMLElement, name: string): string[] {
  const seen = new Map<string, number>()
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = (n.textContent ?? '').trim()
    if (text.length <= 30 || text === name || n.parentElement?.closest('[aria-hidden="true"], form, details > div, [hidden]')) continue
    seen.set(text, (seen.get(text) ?? 0) + 1)
  }
  return [...seen].filter(([, k]) => k > 1).map(([t]) => t)
}

/** Picture places left empty: a fallback fill, an image without a source, or a shaped box with nothing in it. */
export function emptyPictures(root: HTMLElement): string[] {
  const out: string[] = []
  if (root.querySelector('[data-picture-fallback]')) out.push('a fallback fill')
  for (const img of root.querySelectorAll('img')) if (!img.getAttribute('src')) out.push('an image without a source')
  for (const el of root.querySelectorAll('[class*="aspect-"]'))
    if (!el.closest('[aria-hidden="true"]') && !el.querySelector('img') && !(el.textContent ?? '').trim()) out.push(`an empty box: ${el.getAttribute('class')}`)
  return out
}

/** Grids whose last row is left part empty: n items over N columns with no span to close the row. */
export function halfRows(root: HTMLElement): string[] {
  const out: string[] = []
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('form')) continue
    const cls = (el.getAttribute('class') ?? '').split(/\s+/)
    if (!cls.includes('grid')) continue
    const kids = [...el.children]
    if (kids.some(k => /(^|\s|:)(col|row)-span-/.test(k.getAttribute('class') ?? '') && !/last:odd:col-span-2/.test(k.getAttribute('class') ?? ''))) continue
    for (const c of cls) {
      const m = /^(?:(sm|md|lg|xl):)?grid-cols-(\d+)$/.exec(c)
      if (!m) continue
      const n = Number(m[2])
      if (n < 2 || n > 6 || kids.length % n === 0) continue
      const last = kids[kids.length - 1]?.getAttribute('class') ?? ''
      const closes = n === 2 && new RegExp(`(^|\\s)${m[1] ? `${m[1]}:` : ''}last:odd:col-span-2(\\s|$)`).test(last)
      if (!closes) out.push(`${kids.length} items over ${c}`)
    }
  }
  return out
}

const pic = (name: string) => `https://cdn.example.com/test/${name}.webp`

export const RICH: ShowcaseBusiness = {
  name: 'Morning Crumb',
  profession: 'Neighbourhood bakery',
  tagline: 'Bread worth the walk',
  about: 'Two friends who love bread started this small bakery. We bake in small batches, by hand, and we are always happy to talk about what is in the oven.',
  phone: '98765 43210',
  whatsapp: '919876543210',
  email: 'hello@example.com',
  address: '14 Example Lane, Sample Nagar',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411001',
  hours: 'Tue to Sun, 7 am to 8 pm',
  socials: { instagram: 'https://instagram.com/example' },
}

export const RICH_CONTENT: ShowcaseContent = {
  services: [
    { title: 'Sourdough loaves', description: 'Slow-risen bread with a crisp crust.', price: '₹180' },
    { title: 'Breakfast buns', description: 'Soft buns, sweet and savoury.', price: '₹60' },
    { title: 'Celebration cakes', description: 'Made to order for your day.', price: 'From ₹900', image: pic('cake') },
    { title: 'Cookies by the box', description: 'A dozen of our favourites.', price: '₹350' },
    { title: 'Coffee and tea', description: 'Brewed to go with the bakes.', price: '₹90' },
    { title: 'Office orders', description: 'Boxes of bakes for your team.', price: 'On request' },
  ],
  work: Array.from({ length: 7 }, (_, i) => ({ title: `Bake number ${i + 1}`, image: pic(`work${i + 1}`), ...(i === 0 ? { link: 'https://example.com/bake' } : {}) })),
  reviews: [
    { name: 'Asha', quote: 'The sourdough is the best part of my week.', rating: 5, source: 'Google' },
    { name: 'Ravi', quote: 'Lovely people and lovely buns.', rating: 5 },
    { name: 'Meera', quote: 'Our wedding cake was perfect.', rating: 4, source: 'Google' },
    { name: 'Tom', quote: 'Great coffee to go with a warm cookie.', rating: 5 },
    { name: 'Fatima', quote: 'We order for the office every Friday.', rating: 5 },
  ],
  stats: [
    { value: '12', label: 'Kinds of bread' },
    { value: '2018', label: 'Baking since' },
    { value: '4.9', label: 'Average rating' },
    { value: '300+', label: 'Cakes a year' },
  ],
  faqs: [
    { q: 'Do you take custom orders?', a: 'Yes, tell us what you have in mind.' },
    { q: 'Can I order for an office?', a: 'Yes, boxes of any size.' },
    { q: 'Do you bake without eggs?', a: 'Many of our bakes are eggless.' },
  ],
  pictures: [{ image: pic('mood1'), ai: true }, { image: pic('mood2'), ai: true }],
  words: { trade: 'food', headline: 'Bread worth the walk', story_title: 'Two friends and an oven' },
}

export const LITTLE: ShowcaseBusiness = { name: 'Mira Tailoring', phone: '98765 43210' }
export const LITTLE_CONTENT: ShowcaseContent = { ...emptyShowcaseContent(), services: [{ title: 'Alterations' }] }

/** Everything but a photo. */
export const NO_PHOTO_CONTENT: ShowcaseContent = {
  ...RICH_CONTENT,
  services: RICH_CONTENT.services.map(s => ({ ...s, image: null })),
  work: [],
  pictures: [],
}

export const LONG: ShowcaseBusiness = {
  ...RICH,
  name: 'The Extraordinarily Wonderful Neighbourhood Bakery And Confectioners',
  profession: 'Bakery, confectioners, caterers and makers of very large celebration cakes',
  email: 'a.very.long.mailbox.name.for.orders@subdomain.example.com',
  address: 'Shop number 4, Ground floor, Building with a remarkably long name, Opposite the old municipal garden',
  hours: 'Tuesday to Sunday from seven in the morning until eight in the evening, closed on Mondays',
}
export const LONG_CONTENT: ShowcaseContent = {
  ...RICH_CONTENT,
  services: RICH_CONTENT.services.map(s => ({ ...s, title: `${s.title} with a remarkably long name that wraps`, description: `${s.description} `.repeat(4).trim() })),
  reviews: RICH_CONTENT.reviews.map(r => ({ ...r, name: `${r.name} Supercalifragilisticexpialidocious`, quote: `${r.quote} `.repeat(5).trim() })),
  words: {
    headline: 'Supercalifragilisticexpialidocious bread for absolutely everyone',
    lead: 'A very long opening line that goes on and on to see whether the opening still holds together when the words are as long as they may be.',
    cta: 'Order your favourite bake',
  },
}

export const ABROAD: ShowcaseBusiness = {
  name: 'Kleine Backstube',
  profession: 'Bakery',
  phone: '+49 30 1234567',
  email: 'hallo@example.de',
  address: 'Beispielstrasse 5',
  city: 'Berlin',
  hours: 'Mon to Sat, 7:00 to 18:00',
}
export const ABROAD_CONTENT: ShowcaseContent = { ...RICH_CONTENT, words: undefined }

export const DATA: [string, ShowcaseBusiness, ShowcaseContent][] = [
  ['rich', RICH, RICH_CONTENT],
  ['very little', LITTLE, LITTLE_CONTENT],
  ['no photo', RICH, NO_PHOTO_CONTENT],
  ['very long words', LONG, LONG_CONTENT],
  ['abroad', ABROAD, ABROAD_CONTENT],
]

export const viewOf = (business: ShowcaseBusiness, content: ShowcaseContent): ShowcaseView => ({ business, content, leadEndpoint: '/api/leads' })
