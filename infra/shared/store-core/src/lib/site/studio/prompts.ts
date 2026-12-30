import type { PageKey } from '@jeffi/site-blocks'
import { HTML_TAGS, LIBRARY_MODULE, SIDES_RULE } from '../code/allow'
import { codeRules } from '../code/library'
import { PRODUCT_FIELDS } from '../code/parts/common'
import { factsText } from './facts'
import { libraryText } from './library'
import { SLIDE_RULES, isSlideLayout } from './slide-rules'
import type { DesignDirection, PlannedPage, PlannedSection, SectionRhythm, StudioBrief } from './types'
import { uiStyle } from './ui-styles'
import { utilityRules } from './utility'
import { saidAbroad } from '../abroad-words'
import { placeOf, wordsIn } from './place'

type Place = Pick<StudioBrief, 'country' | 'language'>

/** The page's component library, described for the store's country. */
const library = (page: PageKey, b?: Place) => (placeOf(b).isIndia ? libraryText(page) : saidAbroad(libraryText(page)))

// The section prompts: who writes, the code engine's TSX rules (codeRules), responsive and theme rules, the page's
// component library, then the store, the direction, the page plan and the one section asked for.

// What the code engine's rules (codeRules) leave to the studio.
// The section is written against a sample catalogue but goes live on the store's own, which starts empty.
const DATA_RULE = [
  'Never type product names, prices, ratings, reviews or offers yourself: they come from the data components, so the section stays live when real products replace the sample ones.',
  'Never name a category, brand or product by slug or text (no category: "dog-food", no "/categories/cats", no tabs per category): the live store has its own. List them with <Categories>/<Brands> and link with c.url, b.url, p.url; filter <Products> by sort, featured or onSale.',
  'Pictures only from data (p.image, c.image, o.image, h.image, s.logo). Never an <Image> without a src: where there is no picture, design with colour, type and icons.',
  'On the home page the opening section always shows a picture, through <HeroPicture> (the first live offer\'s picture, else a featured product\'s photo, else a category\'s, else a designed fill): most stores have no offer with a picture, so never take its only picture from <Offers>. With {h => …}, h.kind === "offer" is a campaign picture for a full-bleed banner; a product or category photo sits beside the words.',
  'A grid of store data must suit any number of items: for a mosaic with one large tile use layout="mosaic", which fits any count; a plain grid needs no spans. itemClassName styles each item.',
  'Phone, email, address and WhatsApp only through <Store>{s => …}</Store>; s.whatsapp may be empty, so guard it: {s.whatsapp && <Link href={`https://wa.me/${s.whatsapp}`} className="…">…</Link>}. Social profiles only through <SocialLinks /> with no props: it shows the profiles the owner set, so never type a social link. An email sign-up only through <NewsletterForm />, where the library has it: it signs shoppers up to the store\'s offer emails.',
  'The store may have no products, categories, brands, reviews or offers yet: a section built only on them stays hidden until they exist, so the first section of a page must not depend on them.',
].join(' ')

// Products always show as the site's own product card (cardSystem below), the same in every list.
const CARD_RULE =
  "Products show as the site's own product card, designed once for this site and the same everywhere: <Products>, <ProductResults>, <RelatedProducts> and <CartUpsell> draw it by themselves, so lay them out with className (a grid, or layout=\"carousel\") and give them no render function. Never give <ProductResults> one (it would lose the endless scroll). Write {p => …} on <Products> only for a layout a card cannot make (a large spotlight, a numbered list, names in a marquee), with <QuickAdd product={p} /> to add to cart and <PriceTag product={p} /> for the price, both outside any link. Cards need room: a grid of them spans the page or its main column; in a narrow column or a slider each card gets a row or a slide of its own (layout=\"carousel\" makes the list itself the slider), never a grid of several columns inside a slide, a <Carousel> or a sidebar."

// The catalogue pages serve every category, brand or search: what is on them comes from the page's own record
// (parts/taxonomy.ts), never typed (studioLint flags a typed <h1> on a category or brand page). The cart and checkout
// keep their working parts roomy (studioLint flags one drawn too narrow).
const PAGE_RULES: Partial<Record<PageKey, string>> = {
  category:
    "This design serves every category page. The page's own category comes from <Category>{c => …}</Category>: its h1 is {c.name}, never typed text, with c.tagline, c.description, c.image (and c.mobileImage), c.parentName/c.parentUrl and c.productCount. <SubCategories> lists its subcategories, <CategoryFaqs> its questions, <SeoText> its longer copy (under the products), <Breadcrumbs> the trail and <ProductResults> its products. Each draws nothing when the category has none, so no section may depend on them alone.",
  brand:
    "This design serves every brand page. The page's own brand comes from <Brand>{b => …}</Brand>: its h1 is {b.name}, never typed text, with b.logo, b.tagline, b.description, b.story, b.image (and b.mobileImage), b.founded, b.origin and b.socials (map them to links). <SeoText> gives its longer copy (under the products), <Breadcrumbs> the trail and <ProductResults> its products.",
  products: '<Breadcrumbs> gives the trail above the products; <ProductResults> the products themselves.',
  search:
    "This design serves every search. What the shopper searched for comes from <SearchQuery>{q => …}</SearchQuery>: the heading uses q.term and q.total, never typed text. <SearchBox variant=\"bar\" /> lets them search again, <Breadcrumbs> gives the trail and <ProductResults> the matches.",
  categories:
    "This page lists every category: <AllCategories> (required) draws them, {c => …} per category with c.children for its subcategories; <Breadcrumbs> gives the trail. Its heading is about the store's range, never a category's name.",
  brands:
    "This page lists every brand: <AllBrands> (required) draws them, featured first, {b => …} per brand; <Breadcrumbs> gives the trail. Its heading is about the brands the store carries, never one brand's name.",
  cart:
    '<CartLines> sits beside the summary (<CartSummary>, <CouponBox>, <CheckoutButton>) in one section, the lines taking at least about 58% of the row on desktop: lg:grid-cols-12 with the lines in lg:col-span-7 or 8 and the summary in lg:col-span-5 or 4, or one column with the summary card after the lines. The summary column is never under about 300px wide. Below lg (phones and tablets) everything stacks in one column, the summary after the lines. Never three or more columns, and never a horizontal scroller or carousel for the lines.',
  checkout:
    '<ContactForm>, <AddressForm>, <DeliveryOptions> and <PaymentStep> stack in one column beside a sticky <OrderSummary>: lg:grid-cols-12 with the steps in lg:col-span-7 and the summary in lg:col-span-5 (lg:sticky lg:top-24 lg:self-start on its box). Below lg it is one column, never two of these side by side; the summary may come first on phones (order-first lg:order-none on it). Never three or more columns for these at any width. Trust badges and help go in their own later section, not in this row.',
  product:
    "The buy box gathers <ProductGallery>, <ProductTitle>, <ProductRating>, <ProductPrice>, <VariantPicker>, <QuantityPicker>, <ProductAddons>, <AddToCart>, <BuyNow> and <WishlistButton>; each reads the page's product, so place it where the composition wants it (no <Product> wrapper needed). Pick each part's variant for the design style: <ProductGallery layout> carousel (swipeable and compact), grid (an editorial spread) or stacked (tall pictures down the page beside a sticky buy box); <VariantPicker style> buttons, swatches (for colour-led products) or dropdown (long lists, minimal styles); <ProductPrice size> full or compact; <ProductAddons layout> cards, chips or list; <RelatedProducts layout> grid or carousel. <AddToCart>, <BuyNow> and <WishlistButton> take className on their box: lay out and style the row around them in the design. On phones the buy box follows the gallery in one column; from lg: the two sit side by side with the buy box sticky (lg:sticky lg:top-24 lg:self-start). <ProductBundle> and <RecentlyViewed> each draw their own heading and show only when they have products: give each a band of its own and write no heading over it. The page has its breadcrumb above the design: write none.",
}

// studioLint's navMenu note catches a header that breaks it.
const HEADER_RULE =
  'This is only the header: the announcement bar is its own section above it, so add no promo, offer or message strip here. On phones and tablets the menu button sits in the logo row, at its left or right edge: never alone on a row, never centred. <NavLinks> draws that button below the width its links show from (from="lg" by default; from="md" shows them from 768px). Links on a centred row of their own (a centred logo over the menu, a wide search with the menu below) need mobile="scroll" on <NavLinks> (that row then keeps its links, scrolling on phones), or <NavLinks> kept at an edge of the logo row until the links move to their own row, with from set to that width.'

// code/responsive.ts checks a section at these widths and sends back what breaks.
export const RESPONSIVE = `One source serves every screen: write mobile-first and make it work at 360px (a phone), 768px (a tablet), 1280px (a laptop) and 1536px (a wide screen). Base classes are for phones, then sm: md: lg: xl: 2xl: for wider screens.
- Nothing scrolls sideways at any of those widths. No fixed pixel width that breaks a small screen: w-full (or a % width) with max-w-[…px], and a pixel width only from the breakpoint where it fits (w-full md:w-[480px]); never w-screen or 100vw. Grids start at grid-cols-1 or grid-cols-2 (never four or more columns on a phone) and gain columns from sm: or md:; rows that may not fit use flex-wrap or flex-col sm:flex-row; min-w-0 on a flex or grid child that holds text. Decorations placed outside their box (negative offsets, translate) sit inside a relative overflow-hidden section. Horizontal scrollers (overflow-x-auto) are fine: the scroller stays within the screen and only its slides are wider.
- Text is never cut or pushed off the screen: no fixed height on a box that holds text (min-h-… instead), break-words on long names and words, no whitespace-nowrap on names or sentences (truncate or line-clamp-2 to cut on purpose), display sizes stepped up from sm: or md: (text-4xl md:text-6xl, never a bare text-6xl), body text at least text-base on phones.
- Every picture sits in a box with a set shape: an aspect on <Image> (aspect="4:5", "1:1", "16:9"…), or an aspect-[…] box it fills with object-cover.
- Tap targets at least 44px tall on phones and tablets: min-h-11, or py-3 on text-sm and text-base buttons and links; icon buttons at least h-11 w-11. A link's icon stands inside the link (inline-flex min-h-11 items-center gap-2), never beside it, where the taller link would leave it too high.
- Nothing works only on hover, which touch screens do not have: a button, link or price that appears on hover stays visible below lg:, and from lg: up shows on focus too (lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100).`

// The direction and the owner's style reach every part, not only the hero.
const DESIGN_RULE =
  "Every element wears the chosen design (the direction and the owner's design style): the header, the footer, product cards, the buy box, the cart, every form and button, not only the opening. Style the wrappers, buttons and inputs around the library parts in that style, and where a part takes a variant or className (layout, style, size, variant, className, itemClassName), choose and style it for the design: never leave a part in its stock look."

const RADIUS = { none: 'rounded-none', sm: 'rounded-md', md: 'rounded-xl', lg: 'rounded-2xl', full: 'rounded-3xl' } as const

export function themeRules(d: DesignDirection): string {
  const t = d.theme
  return `Colours only from the theme: primary-50…900 (brand), accent-50…900, secondary-50…900 (the dark neutral: text and dark bands), the surface/foreground classes, white and black. Never arbitrary colours (no bg-[#…]); opacity modifiers (/80) work on the primary, secondary and accent scales only. Headings: font-display${t.headingCase === 'upper' ? ' uppercase' : ''}${t.headingTracking === 'wide' ? ' tracking-widest' : t.headingTracking === 'tight' ? ' tracking-tight' : ''}. Corners: ${RADIUS[t.radius] ?? 'rounded-xl'} for cards and pictures${t.buttonShape === 'pill' ? ', rounded-full buttons' : t.buttonShape === 'square' ? ', square buttons' : ''}. Cards: ${t.cardStyle === 'shadow' ? 'shadow-md' : t.cardStyle === 'outlined' ? 'a thin border' : 'flat, no border'}. Text on a bg-primary-* or bg-accent-* fill is text-white: the theme turns it into the readable ink for that colour, so never set another colour on those fills. Spacing: ${t.density === 'airy' ? 'generous (py-16 md:py-28)' : t.density === 'compact' ? 'tight (py-6 md:py-10)' : 'balanced (py-10 md:py-16)'}.`
}

export function sectionSystem(page: PageKey, d: DesignDirection, b?: Place): string {
  if (page === 'showcase') return showcaseSystem(d, b)
  if (page === 'card') return cardSystem(d, b)
  const where = placeOf(b)
  return `You are a senior web designer and front-end developer. You write ONE section of a page of ${where.isIndia ? 'an Indian online store' : `an online store in ${where.country}`} as a React component in TSX, styled with Tailwind CSS. Make it distinctive and specific to this store: a real designer's composition, not a generic template.

${codeRules()}
${DATA_RULE}
${CARD_RULE}

${RESPONSIVE}

${themeRules(d)}
${DESIGN_RULE}

Copy: ${where.english}, specific to this store and its shoppers, short headings, no emoji, no prices, discounts, offer codes, numbers (customers served, years, orders, ${where.isIndia ? 'pin codes' : 'postcodes'}) or claims you were not given. Never invent quotes, testimonials, people, experts, panels, awards, certifications, guarantees, or free-shipping, delivery or returns promises the brief does not give. The section labels in the plan are notes for you, not headings: write real headings.

${page === 'header' ? `${HEADER_RULE}\n\n` : ''}${PAGE_RULES[page] ? `${PAGE_RULES[page]}\n\n` : ''}${utilityRules(page)}Reply with one \`\`\`tsx code block and nothing else.

Component library for this page:
${library(page, b)}`
}

export function briefText(b: StudioBrief): string {
  const keep = b.keepWords?.length
    ? `\nThe owner wrote these words on the page being designed again; reuse them as written where they fit (headings, lines, buttons): ${b.keepWords.map(w => `"${w}"`).join(' · ')}`
    : ''
  return `${ownBriefText(b)}${keep}`
}

function ownBriefText(b: StudioBrief): string {
  if (b.kind === 'showcase') return showcaseBriefText(b)
  const st = uiStyle(b.uiStyle)
  const refs = b.references ?? []
  // A store shows shoppers no phone number, so the model is not told it has one.
  const reach = [...Object.keys(b.contact ?? {}).filter(k => k !== 'phone'), ...Object.keys(b.socials ?? {})]
  return `Store: ${b.storeName}. ${b.summary}
Sells: ${b.category}. Shoppers: ${b.audience}. Price tier: ${b.priceTier}.
Voice: ${b.voice}. Words shoppers use: ${b.vocabulary.join(', ') || 'none given'}.${reach.length ? `\nWays to reach the store (show them only from <Store>): ${reach.join(', ')}.` : ''}
Mood: ${b.mood}. Photography: ${b.artDirection}${st ? `\nDesign style the owner picked (follow it in every section): ${st.rules}` : ''}${
    refs.length
      ? `\nSites the owner likes (take their layout feel and rhythm, never their words or pictures): ${refs.map(r => `${r.url}: ${r.feel} ${r.density} spacing, ${r.imageLed ? 'picture-led' : 'type-led'}${r.uppercaseLabels ? ', uppercase labels' : ''}; sections ${r.patterns.slice(0, 6).join(', ')}`).join(' | ')}`
      : ''
  }`
}

export function directionText(d: DesignDirection): string {
  const t = d.theme
  return `Design direction "${d.name}": ${d.layoutFeel}. Palette: primary ${t.primary}, accent ${t.accent}, neutral ${t.neutral}. Fonts: ${t.fontDisplay} for headings, ${t.fontBody} for text. Shape: ${t.radius} corners, ${t.buttonShape} ${t.buttonStyle} buttons, ${t.cardStyle} cards, ${t.shadow} shadows; ${t.density} spacing.`
}

const TONE_CLASS: Record<SectionRhythm['tone'], string> = {
  light: 'a light band (bg-surface)',
  tinted: 'a tinted band (bg-primary-50 or bg-surface-secondary)',
  dark: 'a dark band (bg-secondary-900 with light text)',
  brand: 'a brand band (bg-primary-600 with text-white)',
}
const rhythmLine = (r: SectionRhythm) => `${r.tone} tone, ${r.band}, picture ${r.image}, ${r.emphasis}`

/** This section's place in the page's rhythm and its neighbours', for a Showcase plan that has one; '' otherwise. */
function rhythmText(p: PlannedPage, s: PlannedSection, index: number): string {
  const r = s.rhythm
  if (!r) return ''
  const near = (i: number) => (p.sections[i]?.rhythm ? `${p.sections[i].label} (${rhythmLine(p.sections[i].rhythm!)})` : '')
  const before = near(index - 1)
  const after = near(index + 1)
  return `Rhythm for this section: ${TONE_CLASS[r.tone]}, ${r.band === 'full-bleed' ? 'the band runs edge to edge with the content in a max-w-6xl column' : 'the content sits in a contained max-w-6xl card or column on the page background'}; its picture: ${r.image}; weight: ${r.emphasis === 'airy' ? 'generous space, few elements' : r.emphasis === 'dense' ? 'compact and information-rich' : 'balanced'}.${before ? `\nThe section before it: ${before}.` : ''}${after ? `\nThe section after it: ${after}.` : ''}\nKeep this tone, band and weight so the page alternates; never repeat a neighbour's.`
}

export function sectionUser(b: StudioBrief, d: DesignDirection, p: PlannedPage, s: PlannedSection, index: number): string {
  const must = s.parts.length ? `It must contain: ${s.parts.map(x => `<${x}>`).join(', ')}${s.parts.includes('PaymentStep') ? ' (PaymentStep exactly once, as it is: it is the locked payment step)' : ''}.` : ''
  return `${briefText(b)}

${directionText(d)}

Page: ${p.label}. ${p.approach}
The page's sections, in order:
${p.sections.map((x, i) => `${i === index ? '→' : ' '} ${i + 1}. ${x.label}: ${x.intent} (${x.layout})`).join('\n')}

Write section ${index + 1}, "${s.label}": ${s.intent}
Composition: ${s.layout}. ${s.rhythm ? rhythmText(p, s, index) : 'Make it look different from its neighbours.'}
${must}${isSlideLayout(s.layout) ? `\n\n${SLIDE_RULES}` : ''}`.trim()
}

export function repairText(issues: string[]): string {
  return `The store's compiler rejected that component:
${issues.slice(0, 12).map(i => `- ${i}`).join('\n')}
Fix exactly these problems, keep the design, and return the whole component again in one \`\`\`tsx block.`
}

export function tweakUser(b: StudioBrief, d: DesignDirection, label: string, source: string, instruction: string): string {
  return `${ownBriefText(b)}

${directionText(d)}

This is the section "${label}":
\`\`\`tsx
${source}
\`\`\`

Change it as the owner asks: ${instruction}
Keep everything else, keep every library component it uses, and return the whole component in one \`\`\`tsx block.${source.includes('data-e=') ? `\n\n${EDITOR_RULES}` : ''}${isSlideLayout(source) ? `\n\n${SLIDE_RULES}` : ''}`
}

/**
 * For a section the visual editor has opened (its elements carry `data-e` ids): keep the ids so the owner's selection
 * and layers survive the change, prefer the theme's colours, and place free layers only the way the editor does.
 */
export const EDITOR_RULES = [
  'This section is edited in a visual editor:',
  '- Keep the data-e attribute exactly as it is on every element you keep; give new elements no data-e.',
  '- Prefer the theme colours (bg-surface, bg-surface-secondary, text-foreground, text-foreground-secondary, text-foreground-muted and the primary-/secondary-/accent-50…900 scales) to fixed colours.',
  '- To place an element freely, make it absolute only inside a relative section, in % of the section (left-[12%] top-[30%] w-[40%]), and only from a breakpoint up (lg:absolute lg:left-[12%] …) so phones keep it in the flow; never place text off the section.',
].join('\n')

// ── The site card: one product card per site (lib/site/card.ts), drawn by every product list. Written once, early in
// the build, for the direction and the owner's style.

const cardFields = () =>
  Object.entries(PRODUCT_FIELDS)
    .map(([k, v]) => `p.${k} (${v})`)
    .join(', ')

export function cardSystem(d: DesignDirection, b?: Place): string {
  const where = placeOf(b)
  return `You are a senior web designer and front-end developer. You design the product card of ${where.isIndia ? 'an Indian online store' : `an online store in ${where.country}`}: the one card every product list on its site draws its products with (home sections, listings and search with endless scroll, related products, the cart's suggestions). Write it as ONE React component in TSX, styled with Tailwind CSS, made for this store's design style so it belongs with the sections around it.

The card:
- \`export default function Card({ p }) { return (…) }\`, where p is the product. Its fields: ${cardFields()}. Optionally \`import { … } from '${LIBRARY_MODULE}'\`; no other imports and no other functions; \`const NAME = <literal>\` is allowed before the return.
- Only HTML tags (${[...HTML_TAGS].join(', ')}), <Image>, <Link>, <Icon> and the card parts below. Tailwind classes only: string literals, template literals or ternaries of literals (className={p.inStock ? '…' : '…'}). No style, event handlers, refs or spreads, and no function calls (p.price.formatted is already text).
- ${SIDES_RULE}
- ONE link opens the product, stretched over the whole card: <h3 …><Link href={p.url} className="… after:absolute after:inset-0 after:content-['']">{p.name}</Link></h3>, with relative on the card's root. Never wrap the card, the picture or a button in a link. <QuickAdd> and <WishlistToggle> already sit above the stretched link, so they stay tappable.
- The picture: <Image src={p.image} hoverSrc={p.hoverImage} alt={p.name} aspect="…" sizes="(min-width: 1024px) 25vw, 50vw" /> in one fixed aspect (4:5, 1:1 or 3:4) so cards in a row line up; a product without a picture gets a tinted fill by itself.
- Always the name (line-clamp-2), the price as <PriceTag product={p} /> (on sale it adds a small line with the lowest price of the 30 days before, which the law requires: never hide it, never strike p.mrp by hand) and the add-to-cart button <QuickAdd product={p} className="…" />, styled for this design. Add what suits the style from <DiscountBadge>, <WishlistToggle> (on a corner of the picture), <RatingStars>, <StockBadge>, p.brand or p.category as a small label, and p.badge.
- Phones first: two cards share a 360px phone row (about 160px each), so small text (text-xs, the name text-sm), tight padding (p-2 or p-3), a button at least 44px tall (min-h-[44px]) and nothing wider than the card; from sm: up it may breathe. h-full flex flex-col on the root and mt-auto on the price-and-button block, so cards in a row end level.
- Hover effects only from sm: or lg: up (the picture zooms or swaps to p.hoverImage, the shadow or border shifts) and none that hides the price or the button, which touch screens never hover.
- Accessible: the name in an <h3>, a visible focus ring on the link (focus-visible:outline-none focus-visible:after:ring-2 …), text contrast of at least 4.5:1 on its background, and no meaning carried by colour alone.
- Never type a product name, price, rating, brand or badge: every value comes from p.

${themeRules(d)}

Reply with one \`\`\`tsx code block and nothing else.

Card parts and the pieces a card may use:
${library('card', b)}`
}

export function cardUser(b: StudioBrief, d: DesignDirection): string {
  const st = uiStyle(b.uiStyle)
  return `${briefText(b)}

${directionText(d)}

Design this store's product card${st ? ` in its ${st.name} style. A card in that style: ${st.card}` : ', in this direction'}.
It repeats many times on every page: calm enough to repeat, and unmistakably this site's.`
}

// ── Showcase: a business's one-page site (lib/showcase, page `showcase`). Its own rules instead of the store's: no
// shop parts, its details and content only through the Showcase parts, and sections linked by anchors.

const SHOWCASE_RULES = [
  'This site sells nothing online: there are no products, prices to buy at, cart, checkout or shop parts (Products, Categories, Brands, Reviews, Offers, Store, ProductCard are not available). Use only the Showcase parts below and the decoration parts (Image, Link, Icon, Carousel, Tabs, Accordion, Marquee, Reveal).',
  "The business's details and content come only from its parts, so the page follows when the owner edits them: name, tagline, logo, about, phone, WhatsApp, email, address, hours and map from <Business>{b => …}</Business>; services and their prices from <Services>, work pictures from <Work>, client quotes from <Testimonials>, numbers from <Stats>, questions from <Faqs>, enquiries through <LeadForm />, social profiles with <SocialLinks />. Never type a name, phone number, email, address, hours, service, price, number (but the real facts the brief lists, which you may state as written), quote or question yourself.",
  'Contact links only from <Business>: href={b.whatsappUrl}, href={b.phoneUrl}, href={b.emailUrl}, href={b.mapUrl}. The business may not have given each one: guard it, e.g. {b.whatsappUrl && <Link href={b.whatsappUrl} className="…">Chat on WhatsApp</Link>}.',
  'A detail the business did not give has no row at all: show hours, address, phone, WhatsApp and email only when given, guarding each row (b.hours && …) or drawing the rows from b.facts. Never write a stand-in for a missing one ("Call for today\'s hours", "Message us for timings", "In your neighbourhood", "Address on request", "Coming soon").',
  'One page, linked by anchors: give a section an id from top, about, services, work, reviews, faq, contact (<section id="services">) and link to it with <Link href="#services">. The header links only to the sections the plan has; a section that draws nothing takes its links with it, so never link to an id no section has.',
  'The opening section (the one holding the page\'s h1) always shows a picture through <BusinessPicture> (the owner\'s work photo, else a picture made for this page, else a designed fill); a later section may show <BusinessPicture index={1}>. Other pictures only from data (s.image, w.image, t.avatar, b.logo); never an <Image> without a src (b.initial makes a mark when there is no logo).',
  'Never present a picture as the owner\'s work unless it is: a gallery of their work is <Work> alone (their own uploads), and a <BusinessPicture> is captioned as their work only when p.kind === "work".',
  'Client quotes, names and ratings come only from <Testimonials>: never type a quote, a review, a client\'s name or a star rating. A reviews section shows real reviews or nothing.',
  'The business may have no services, work, testimonials, numbers or questions yet: a section built only on them stays hidden until they exist, so the header, hero and contact sections must not depend on them.',
].join(' ')

function showcaseSystem(d: DesignDirection, b?: Place): string {
  const where = placeOf(b)
  return `You are a senior web designer and front-end developer. You write ONE section of the one-page website of ${where.isIndia ? 'an Indian business or professional' : `a business or professional in ${where.country}`} as a React component in TSX, styled with Tailwind CSS. The page shows who they are, their work, proof and reviews, and gets them enquiries. Make it distinctive and specific to this business: a real designer's composition, not a generic template.

${codeRules()}
${SHOWCASE_RULES}

${RESPONSIVE}

${themeRules(d)}

Copy: ${wordsIn(b)}, specific to this business and its clients, short headings, no emoji, no prices, opening hours, addresses, numbers (clients served, years, projects, ratings) or claims you were not given; the only numbers you may type are the real facts the brief lists, exactly as written there. Never invent quotes, testimonials, people, a founding story, awards, certifications, guarantees or promises the brief does not give. The section labels in the plan are notes for you, not headings: write real headings.

Reply with one \`\`\`tsx code block and nothing else.

Component library for this page:
${libraryText('showcase')}`
}

function showcaseBriefText(b: StudioBrief): string {
  const st = uiStyle(b.uiStyle)
  const refs = b.references ?? []
  const reach = [...Object.keys(b.contact ?? {}), ...Object.keys(b.socials ?? {})]
  return `Business: ${b.storeName}. ${b.summary}
What they do: ${b.category}. Clients: ${b.audience}. Price level: ${b.priceTier}.
Voice: ${b.voice}. Words their clients use: ${b.vocabulary.join(', ') || 'none given'}.${factsText(b.facts, b.language) ? `\n${factsText(b.facts, b.language)} Mention the Google rating in the opening or the about section when it fits, in those words; <Stats> draws all of them.` : ''}${reach.length ? `\nWays to reach them (show them only from <Business>): ${reach.join(', ')}.` : ''}
Mood: ${b.mood}. Pictures: ${b.artDirection}${st ? `\nDesign style the owner picked (follow it in every section): ${st.rules}` : ''}${
    refs.length
      ? `\nSites the owner likes (take their layout feel and rhythm, never their words or pictures): ${refs.map(r => `${r.url}: ${r.feel} ${r.density} spacing, ${r.imageLed ? 'picture-led' : 'type-led'}${r.uppercaseLabels ? ', uppercase labels' : ''}; sections ${r.patterns.slice(0, 6).join(', ')}`).join(' | ')}`
      : ''
  }`
}
