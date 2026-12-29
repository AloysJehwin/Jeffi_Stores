import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { defineCodeComponent, type RenderCtx } from '../registry'
import { MAX_EACH } from '../allow'
import type { SiteData } from '../../data/types'
import { emptyShowcaseContent, type ShowcaseView } from '@/lib/showcase/types'
import { businessView, faqViews, mapView, pictureView, serviceViews, statViews, testimonialViews, workViews } from '@/lib/showcase/views'
import { ASPECTS, CodeImage, ItemsLayout, TESTIMONIAL_SLIDE, markSpot } from '@/components/visitor/site/code/common/tiles'
import { motifFor } from '@/lib/showcase/motif'
import { layoutProps } from './common'
import { spotId } from '@/lib/showcase/spots'
import { LABEL_KEYS, WORDS_BINDING, wordsRecord, type WordLabels } from '@/lib/showcase/words'
import { FaqList, ServiceCard, ShowAll, StatTile, TestimonialCard, WorkTile } from '@/components/visitor/site/code/parts/showcase/tiles'
import LeadFormPart, { type LeadField } from '@/components/visitor/site/code/parts/showcase/LeadFormPart'
import MapFrame from '@/components/visitor/site/code/parts/showcase/MapFrame'
import BusinessMark from '@/components/visitor/site/code/parts/showcase/BusinessMark'
import { monogram } from '@/lib/site/monogram'

// The Showcase parts: a business's one-page site reads its details and content (services, work, reviews, stats, FAQs)
// through these, from SiteData.showcase() (lib/showcase/site-data.ts), and takes leads with LeadForm. Only the
// `showcase` page may use them; that page takes no shop part, only these and the decoration parts (library.ts
// SHOWCASE_DECOR).

const PAGES: ['showcase'] = ['showcase']
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined)
const view = async (data: SiteData): Promise<ShowcaseView | null> => (data.showcase ? data.showcase().catch(() => null) : null)
/** In the studio's preview, each record with the place its picture fills. */
const marked = <T extends object>(list: T[], kind: 'service' | 'work', ctx: RenderCtx): (T & { spot?: string })[] => (ctx.spots ? list.map((x, i) => ({ ...x, spot: spotId(kind, i) })) : list)
const items = <T,>(list: T[], ctx: RenderCtx, tile: (item: T, i: number) => ReactNode, from = 0) =>
  list.slice(0, MAX_EACH - from).map((it, i) => (ctx.renderItem ? ctx.renderItem(it, from + i) : tile(it, from + i)))
/**
 * Every service and review can be read: a list or a carousel shows them all, another layout its first `first` and the
 * rest under a "Show all" that opens them in place.
 */
const split = <T,>(list: T[], first: number, layout: string): [T[], T[]] => (layout === 'list' || layout === 'carousel' ? [list, []] : [list.slice(0, first), list.slice(first)])

defineCodeComponent({
  name: 'Business',
  pages: PAGES,
  props: z.object({}),
  binding: {
    name: 'business name',
    tagline: 'tagline (may be empty)',
    profession: 'what they do, e.g. "Wedding photographer" (may be empty)',
    about: 'about text (may be empty)',
    logo: 'logo URL or null',
    initial: "the name's first letter (for their mark where there is no logo, use <BusinessMark />)",
    phone: 'phone as written (may be empty)',
    phoneUrl: 'tel: link for the phone, or empty',
    whatsapp: 'WhatsApp number (may be empty)',
    whatsappUrl: 'https://wa.me/… chat link, or empty',
    email: 'email (may be empty)',
    emailUrl: 'mailto: link, or empty',
    address: 'street address (may be empty)',
    city: 'city',
    state: 'state',
    pincode: 'PIN code',
    location: '"City, State" (may be empty)',
    fullAddress: 'address, city, state and PIN on one line (may be empty)',
    hours: 'opening hours (may be empty)',
    mapUrl: 'map link for the address, or empty',
    hasMap: 'true when <BusinessMap /> shows their place: guard its wrapper with it ({b.hasMap && …})',
    socials: 'array of { network, href, label } (may be empty)',
    year: 'the current year',
    facts: 'only the details the business gave, as rows: array of { key ("hours", "address", "phone", "whatsapp" or "email"), label, value, href (a link, empty for hours), icon (an Icon name) }; {b.facts.map(f => …)} draws hours, address and contact rows with no row for a missing one',
  },
  describe:
    "The business's details, once: <Business>{b => <a href={b.whatsappUrl}>Chat on WhatsApp</a>}</Business>. Name, logo, contact details, hours, address and socials come only from here. A detail the business did not give has no row at all: guard each one (b.hours && …) or draw the rows from b.facts; never a stand-in such as \"Call for today's hours\" or \"In your neighbourhood\".",
  async render(_props, ctx) {
    if (!ctx.renderItem) return null
    const v = await view(ctx.data)
    return v ? ctx.renderItem(businessView(v.business), 0) : null
  },
})

defineCodeComponent({
  name: 'BusinessMap',
  pages: PAGES,
  props: z.object({
    optional: z.boolean().default(false).describe('true beside the address rows: the section shows without the map, which only the map would otherwise carry'),
  }),
  describe:
    "The business's place on Google's map with a link for directions, from the map link they gave; nothing without one (their address rows stay the way to find them). It belongs in the visit or contact section; className styles its frame (border, rounding, background).",
  count: async (props, data) => {
    if ((props as { optional?: boolean }).optional) return 1
    const v = await view(data)
    return v && mapView(v.business, v.country) ? 1 : 0
  },
  async render(props, ctx) {
    const v = await view(ctx.data)
    const map = v ? mapView(v.business, v.country) : null
    if (!v || !map) return null
    const t = await getTranslations('ui.showcaseParts.map')
    return <MapFrame {...map} title={t('title', { name: v.business.name })} showLabel={t('show')} consentNote={t('consent')} directionsLabel={t('directions')} className={str(props.className)} />
  },
})

defineCodeComponent({
  name: 'BusinessMark',
  pages: PAGES,
  props: z.object({}),
  describe:
    "The business's own mark where it has no logo: the first two letters of its name on the theme's colours, the same drawing as its browser tab icon. In the top bar and footer: {b.logo ? <Image src={b.logo} … /> : <BusinessMark className=\"h-10 w-10 shrink-0 rounded-lg\" />}. It fills the box className gives it (size and rounding).",
  async render(props, ctx) {
    const v = await view(ctx.data)
    return v ? <BusinessMark letters={monogram(v.business.name)} className={str(props.className)} /> : null
  },
})

defineCodeComponent({
  name: 'Words',
  pages: PAGES,
  props: z.object({}),
  binding: WORDS_BINDING,
  describe:
    "The page's words, once: <Words>{w => <h2>{w.services_title}</h2>}</Words>. Every heading, sentence and button text comes from here and always has a text; the short labels from w.label, the section links from w.nav, the first way to reach the business from w.reach. A section writes no words of its own.",
  async render(_props, ctx) {
    if (!ctx.renderItem) return null
    const v = await view(ctx.data)
    if (!v) return null
    // i18n-keys: ui.showcaseParts.labels.*
    const t = await getTranslations('ui.showcaseParts.labels')
    return ctx.renderItem(wordsRecord(v, Object.fromEntries(LABEL_KEYS.map(k => [k, t(k)])) as WordLabels), 0)
  },
})

const PictureProps = z.object({
  index: z.number().int().min(0).max(5).default(0).describe('which picture: 0 in the opening, 1, 2… in later sections so they differ'),
  aspect: z.enum(ASPECTS).default('4:5').describe('the picture shape without a render function'),
  fit: z.enum(['cover', 'contain']).default('cover'),
  sizes: z.string().max(200).regex(/^[\w\s(),.:%-]*$/).optional().describe('e.g. "(min-width: 1024px) 50vw, 100vw"'),
  priority: z.boolean().default(false).describe('load it eagerly even outside the first section'),
})
defineCodeComponent({
  name: 'BusinessPicture',
  pages: PAGES,
  props: PictureProps,
  binding: {
    kind: '"work" (the owner\'s own photo of their work), "mood" (a picture made for this page: never call it their work, a project or a client\'s) or "none" (no picture yet: <Image src={p.image}> draws a designed fill)',
    image: 'picture URL, or null when there is none yet',
    alt: 'what it shows (may be empty)',
  },
  describe:
    "A picture for the page that is always there: the owner's photo of their work, else a picture made for this page, else a designed fill in the theme's colours. The opening section always has one. Without a render function, the picture itself (aspect, fit); {p => …} to lay it out yourself.",
  async render(props, ctx) {
    const p = props as z.infer<typeof PictureProps>
    const v = await view(ctx.data)
    const pic = pictureView(v?.business ?? { name: '' }, v?.content ?? emptyShowcaseContent(), p.index)
    const spot = ctx.spots ? spotId('page', p.index) : null
    if (ctx.renderItem) return ctx.renderItem(spot ? { ...pic, spot } : pic, 0)
    const motif = pic.image ? undefined : motifFor(v?.business ?? { name: '' }, v?.content)
    return <CodeImage edit={spot ? { ...ctx.edit, ...markSpot(spot, !pic.image) } : ctx.edit} src={pic.image} alt={pic.alt} aspect={p.aspect} fit={p.fit} sizes={p.sizes ?? '(min-width: 1024px) 50vw, 100vw'} priority={p.priority || ctx.claimPriority()} className={str(props.className)} motif={motif} />
  },
})

const ServicesProps = z.object({ limit: z.number().int().min(1).max(24).default(12), aspect: z.enum(ASPECTS).optional().describe('picture shape of the default cards'), ...layoutProps })
defineCodeComponent({
  name: 'Services',
  pages: PAGES,
  props: ServicesProps,
  binding: { title: 'service name', description: 'what it is (may be empty)', price: 'price as the owner wrote it, e.g. "From 2,000" (may be empty)', image: 'image URL or null', number: '"01", "02"…' },
  describe: "The business's services. Without a render function each shows as a card (picture, name, description, price).",
  count: async (props, data) => {
    const v = await view(data)
    return v ? Math.min(serviceViews(v.content).length, (props as z.infer<typeof ServicesProps>).limit) : 0
  },
  async render(props, ctx) {
    const p = props as z.infer<typeof ServicesProps>
    const v = await view(ctx.data)
    const all = v ? marked(serviceViews(v.content), 'service', ctx) : []
    if (!all.length) return null
    const t = await getTranslations('ui.showcaseParts')
    const [head, rest] = split(all, p.limit, p.layout)
    const drawn = (list: typeof all, from: number) => (
      <ItemsLayout fit layout={p.layout} className={str(props.className)} itemClassName={p.itemClassName} label={t('services')} fallbackGrid="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items(list, ctx, (s, i) => <ServiceCard key={i} s={s} aspect={p.aspect} />, from)}
      </ItemsLayout>
    )
    return (
      <>
        {drawn(head, 0)}
        {rest.length > 0 && <ShowAll label={t('showAll', { count: all.length })}>{drawn(rest, head.length)}</ShowAll>}
      </>
    )
  },
})

const WorkProps = z.object({
  limit: z.number().int().min(1).max(24).default(12),
  aspect: z.enum(ASPECTS).optional().describe('picture shape of the default tiles (default 1:1)'),
  skipFirst: z.number().int().min(0).max(5).default(0).describe("how many of the page's first pictures the opening above shows: their work is left out while three or more others remain"),
  ...layoutProps,
})
/** The work a gallery shows: without what the page's first `skip` pictures already show, while three or more remain. */
function gallery<T extends { image: string | null }>(v: ShowcaseView, list: T[], skip: number | undefined): T[] {
  if (!skip) return list
  const above = new Set(Array.from({ length: skip }, (_, i) => pictureView(v.business, v.content, i).image).filter(Boolean))
  const rest = list.filter(w => !above.has(w.image))
  return rest.length >= 3 ? rest : list
}
defineCodeComponent({
  name: 'Work',
  pages: PAGES,
  props: WorkProps,
  binding: { title: 'title (may be empty)', description: 'short description (may be empty)', image: 'picture URL (always set)', link: 'https link to the project, or empty', number: '"01", "02"…' },
  describe: "Work samples: only the owner's own uploads (a portfolio gallery), so a section built on it hides, with the links to it, until they add some; never fill a gallery with <BusinessPicture>. Without a render function each shows as a picture tile with its caption. skipFirst={n} when the opening shows the page's first n pictures, so the gallery does not repeat them.",
  count: async (props, data) => {
    const v = await view(data)
    const p = props as z.infer<typeof WorkProps>
    return v ? Math.min(gallery(v, workViews(v.content), p.skipFirst).length, p.limit) : 0
  },
  async render(props, ctx) {
    const p = props as z.infer<typeof WorkProps>
    const v = await view(ctx.data)
    const list = v ? gallery(v, marked(workViews(v.content), 'work', ctx), p.skipFirst).slice(0, p.limit) : []
    if (!list.length) return null
    const t = await getTranslations('ui.showcaseParts')
    return (
      <ItemsLayout fit layout={p.layout} className={str(props.className)} itemClassName={p.itemClassName} label={t('ourWork')} fallbackGrid="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5">
        {items(list, ctx, (w, i) => <WorkTile key={i} w={w} aspect={p.aspect} priority={i === 0 && ctx.claimPriority()} />)}
      </ItemsLayout>
    )
  },
})

const TestimonialsProps = z.object({ limit: z.number().int().min(1).max(12).default(6), minRating: z.number().int().min(1).max(5).default(1), ...layoutProps })
defineCodeComponent({
  name: 'Testimonials',
  pages: PAGES,
  props: TestimonialsProps,
  binding: { name: "client's name", quote: 'what they said', rating: '1–5 or null', stars: 'the rating as "★★★★★", or empty', source: 'where it was said, e.g. "Google" (may be empty)', date: 'when it was written, as the review says ("2 months ago"), or empty', avatar: 'photo URL or null', initial: "the name's first letter", initials: 'the name\'s initials ("AR"), for a circle when there is no photo' },
  describe: "What clients say about the business: only the reviews the owner added, so a section built on it hides until there are some; never write a quote, a name or a rating yourself. Without a render function each shows as a quote card.",
  count: async (props, data) => {
    const p = props as z.infer<typeof TestimonialsProps>
    const v = await view(data)
    return v ? Math.min(testimonialViews(v.content).length, p.limit) : 0
  },
  async render(props, ctx) {
    const p = props as z.infer<typeof TestimonialsProps>
    const v = await view(ctx.data)
    // The reviews it features (minRating) come first, then the others, so that every review can be read.
    const featured = v ? testimonialViews(v.content, p.minRating) : []
    const all = v ? [...featured, ...testimonialViews(v.content).filter(r => r.rating != null && r.rating < p.minRating)] : []
    if (!all.length) return null
    const t = await getTranslations('ui.showcaseParts')
    const [head, rest] = split(all, Math.min(p.limit, featured.length || p.limit), p.layout)
    // The slide width is for the carousel only: on a grid's items it shrank each card to a third of its cell.
    const drawn = (list: typeof all, from: number) => (
      <ItemsLayout fit layout={p.layout} className={str(props.className)} itemClassName={p.itemClassName || (p.layout === 'carousel' ? TESTIMONIAL_SLIDE : undefined)} label={t('testimonials')} fallbackGrid="grid gap-5 md:grid-cols-3">
        {items(list, ctx, (r, i) => <TestimonialCard key={i} t={r} />, from)}
      </ItemsLayout>
    )
    return (
      <>
        {drawn(head, 0)}
        {rest.length > 0 && <ShowAll label={t('showAll', { count: all.length })}>{drawn(rest, head.length)}</ShowAll>}
      </>
    )
  },
})

const StatsProps = z.object({ limit: z.number().int().min(1).max(8).default(4), ...layoutProps })
defineCodeComponent({
  name: 'Stats',
  pages: PAGES,
  props: StatsProps,
  binding: { value: 'the number as written, e.g. "500+"', label: 'what it counts, e.g. "weddings shot"' },
  describe: 'Numbers the business is proud of. Without a render function each shows as a big number over its label.',
  count: async (props, data) => {
    const v = await view(data)
    return v ? Math.min(statViews(v.content).length, (props as z.infer<typeof StatsProps>).limit) : 0
  },
  async render(props, ctx) {
    const p = props as z.infer<typeof StatsProps>
    const v = await view(ctx.data)
    const list = v ? statViews(v.content).slice(0, p.limit) : []
    if (!list.length) return null
    const t = await getTranslations('ui.showcaseParts')
    return (
      <ItemsLayout fit layout={p.layout} className={str(props.className)} itemClassName={p.itemClassName} label={t('numbers')} fallbackGrid="grid grid-cols-2 gap-6 md:grid-cols-4">
        {items(list, ctx, (s, i) => <StatTile key={i} s={s} />)}
      </ItemsLayout>
    )
  },
})

const FaqsProps = z.object({
  limit: z.number().int().min(1).max(20).default(10).describe('kept for older pages: every question shows'),
  multiple: z.boolean().default(false).describe('default list: let several answers be open at once'),
  defaultOpen: z.boolean().default(true).describe('default list: open the first answer'),
})
defineCodeComponent({
  name: 'Faqs',
  pages: PAGES,
  props: FaqsProps,
  binding: { question: 'the question', answer: 'the answer' },
  describe: 'Questions clients ask, with answers. Without a render function they show as an accordion; with one, wrap it in <Accordion> to draw <AccordionItem title={f.question}>.',
  count: async (props, data) => {
    const v = await view(data)
    return v ? Math.min(faqViews(v.content).length, MAX_EACH) : 0
  },
  async render(props, ctx) {
    const p = props as z.infer<typeof FaqsProps>
    const v = await view(ctx.data)
    // A list: every question shows.
    const list = v ? faqViews(v.content).slice(0, MAX_EACH) : []
    if (!list.length) return null
    if (ctx.renderItem) return <div className={str(props.className)}>{list.map((f, i) => ctx.renderItem!(f, i))}</div>
    return <FaqList faqs={list} multiple={p.multiple} defaultOpen={p.defaultOpen} className={str(props.className)} />
  },
})

const LeadFormProps = z.object({
  fields: z
    .array(z.enum(['name', 'phone', 'email', 'message']))
    .min(1)
    .max(4)
    .default(['name', 'phone', 'message'])
    .describe('the name is always asked, and a phone or an email'),
  submitLabel: z.string().trim().min(1).max(40).default('Send'),
  successText: z.string().trim().min(1).max(200).default('Thank you. We will get back to you soon.'),
  messagePlaceholder: z.string().trim().max(120).optional(),
})
defineCodeComponent({
  name: 'LeadForm',
  pages: PAGES,
  // A business page without a way to reach the business defeats it: the editors refuse to remove the form.
  required: ['showcase'],
  props: LeadFormProps,
  describe: 'The enquiry form: visitors leave their name, phone or email and a message, and the business gets it as a lead. className lays out the form (e.g. "grid gap-4 sm:grid-cols-2").',
  async render(props, ctx) {
    const p = props as z.infer<typeof LeadFormProps>
    const v = await view(ctx.data)
    const asked = new Set<LeadField>(['name', ...p.fields])
    if (!asked.has('phone') && !asked.has('email')) asked.add('phone')
    const fields = (['name', 'phone', 'email', 'message'] as LeadField[]).filter(f => asked.has(f))
    return (
      <LeadFormPart
        endpoint={v?.leadEndpoint ?? null}
        fields={fields}
        submitLabel={p.submitLabel}
        successText={p.successText}
        messagePlaceholder={p.messagePlaceholder}
        className={str(props.className)}
      />
    )
  },
})
