# Showcase section versions

The ready-made Showcase designs are built from these files: `<look>/<kind>.<variant>.jsx`, one section each, written
once by hand. `generate-showcase.ts` turns them into `infra/shared/store-core/src/lib/site/themes/showcase/versions/<look>.json`
and a test keeps the two equal; a design (`themes/showcase/designs.ts`) lists the versions it is made of. The AI never
writes or changes a section: it only fills the words.

## A file

```jsx
// label: Services as a ruled price list
// needs: prices
// facts: phone, email
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="...">
          ...{w.services_title}...
        </section>
      )}
    </Words>
  )
}
```

- `label`: one line on what it looks like (shown to the person choosing), at most 80 characters: the page check
  drops a code section with a longer label, and the generator refuses one.
- `needs`: what the business must have for it to look as meant: `photo` (one picture), `photos3`, `work3` (three
  pictures of their work), `reviews2`, `rating`, `hours`, `map` (an address), `prices` (most services priced),
  `services3`, `story`, `numbers2`. A business without it gets another version of the same kind.
- `facts`: the facts it shows as text: `phone`, `email`, `address`, `hours`. Each fact is shown once on a page, so the
  designs pick versions whose facts don't clash. Exactly what is declared must show (with full data); a version that
  declares none shows none. Headers, openings and footers show none (an opening may show `hours` and `address` only as
  its point, like a counter).

Kinds and the anchor each must carry: `header` (`id="top"`), `opening` (the only `h1` of the page), `services`
(`id="services"`), `why`, `story` (`id="about"`), `numbers`, `work` (`id="work"`), `reviews` (`id="reviews"`), `steps`,
`questions` (`id="faq"`), `visit` (`id="visit"`), `call`, `contact` (`id="contact"`), `footer`. Below the opening, `h2`
for the section heading and `h3` inside it, never a skipped level.

## Words, never your own

A section writes no word of its own: every heading, sentence, button and label comes from `w`, and every fact from
`<Business>{b => ...}</Business>`. No letters in JSX text or in `alt`, `aria-label`, `title`, `placeholder` (digits and
punctuation are fine).

- `w.<key>`: `eyebrow` (what the business is, a few words), `headline`, `lead`, `cta` (main button), `cta2` (to the
  services), `services_title`, `services_lead`, `why_title`, `why1_title`…`why3_text`, `story_title`, `story_text`,
  `numbers_title`, `work_title`, `work_lead`, `reviews_title`, `reviews_lead`, `steps_title`, `step1_title`…`step3_text`,
  `questions_title`, `questions_lead`, `visit_title`, `visit_lead`, `call_title`, `call_lead`, `contact_title`,
  `contact_lead`, `footer_line`. Lengths: `infra/shared/store-core/src/lib/showcase/words.ts` (WORDS).
- `w.label.<key>`: `call`, `whatsapp`, `email`, `directions`, `hours`, `address`, `phone`, `backToTop`, `sections`,
  `viewProject`, `follow`, `rated`, `about`, `services`, `gallery`, `reviews`, `questions`, `contact`.
- `w.nav`: the page's sections as `{ label, href }`, for `w.nav.map((n, i) => ...)`.
- `w.reach`: the first way to reach the business, `{ href, target, icon, label }`; the main button is
  `<Link href={w.reach.href} target={w.reach.target}><Icon name={w.reach.icon} /> {w.cta}</Link>`.
- `b`: `name`, `initial`, `logo`, `phone`, `phoneUrl`, `whatsappUrl`, `email`, `emailUrl`, `address`, `city`,
  `location`, `fullAddress`, `hours`, `mapUrl`, `socials`, `year`. Never `b.tagline`, `b.about` or `b.profession`: the
  words already say them. Guard every optional fact (`{b.phoneUrl && ...}`).

## Parts and code

The code is a safe subset of JSX: HTML tags, `const NAME = literal`, `.map` over `w.nav` or a const, `&&`, `||`,
`?:`, template literals. No function calls, `svg`, `button`, `form`, `input`, `iframe` or `style`. Links are `<Link>`,
pictures `<Image>` and icons `<Icon name>` (names in `infra/shared/store-core/src/lib/site/code/parts/common.tsx`).
Showcase parts (`parts/showcase.tsx`): `Business`, `BusinessPicture index` (`p.image`, `p.alt`), `Services`
(`s.title`, `s.description`, `s.price`, `s.image`), `Work` (`item.title`, `item.image`, `item.link`), `Testimonials`
(`t.quote`, `t.name`, `t.source`, `t.rating`, `t.initial`, `t.avatar`; `limit`, `minRating`), `Stats` (`st.value`,
`st.label`), `Faqs` (`f.question`, `f.answer`), `LeadForm`, `SocialLinks`, plus `Reveal`, `Marquee`, `Accordion`.
Data parts take `layout` (`grid`, `list`, `mosaic`, `carousel`) and `itemClassName`; never wrap a data part in
`<Carousel>` (it would make the whole list one slide). One kind of data list in a section, and none beside the form.

Classes are Tailwind with theme tokens only: `primary-*`, `accent-*`, `secondary-*` (50–900), `white`, `surface`,
`surface-secondary`, `foreground`, `foreground-secondary`, `foreground-muted`, `border-default`; never a named colour
(`rose-500`) or `[#hex]`. Logical sides (`ms`, `pe`, `start`, `end`, `border-s`) so pages read right to left too.

## The craft floor

- Phone first: the classes without a prefix are the phone layout; `sm`/`md`/`lg` add the wider ones. Taps at least
  44 px (`min-h-11`); a button that stops growing from `sm` (`sm:grow-0`) drops its fixed width there too
  (`sm:basis-auto`), so its words stay on one line.
- A calm phone top: the name or logo, one button and a menu. Nothing is sticky or fixed below `md`, no row of the header
  scrolls sideways (its sections sit behind a `details` menu whose list opens in the page's flow, covering nothing),
  and a picture above the headline is at most 16:9 on a phone, so the headline and the main action stay in the first screen.
- One focal point per section, and in the opening the offer, the main action and a proof (a picture, their name, their
  place) in the first screen.
- Rhythm: tight groups, generous separation, more space above a heading than below it; sections alternate in weight.
- Close every row: a list of 1 to 8 items never leaves a half-empty row (one column, two columns with
  `md:last:odd:col-span-2` on the item, `flex-wrap` with `grow`, `mosaic` or `carousel`).
- Never an empty picture place: a version that shows a picture declares `photo` (or `photos3`) and still draws well
  without one (`{p.image && ...}` with a designed layout around it); `s.image` and `t.avatar` are always guarded.
- A picture never stretches its neighbour: in a row of cards a service with a picture keeps the others' height (a small
  picture beside the words from `md`) or takes a row of its own, and two tall photos never follow each other on a phone
  (a story photo is 4:3 there).
- No label or eyebrow above a heading: the heading carries its own weight. `w.eyebrow` sits beside the name, under the
  headline as a byline, or on a picture as a caption.
- No numbers (01, 02) on items unless they are a real sequence (steps). No row of same-size cards of icon, heading and
  text as a section's structure. No gradient text, no hard offset shadows, no monospace as a costume, no thick coloured
  border on one side of a card or callout, no glyphs or emoji as icons.
- Motion: at most one `Reveal`, and only in openings; the page has one authored moment.
- Type: body text at most `max-w-prose` wide, display at most `text-8xl`, tracking no tighter than `tracking-tight`,
  `text-balance` on headings and `text-pretty` on paragraphs, long words break (`break-words`) and no text is cut short (no `truncate`: names and captions wrap or are clamped
  to two lines).
- Contrast: only the text-on-fill pairs of the look's ink rule (`LOOK_INK` in `themes/showcase/palettes.ts`), which
  hold at AA in all five of its palettes; secondary text on a coloured band is that band's ink at 90 %, never grey. A rating is the number in the
  text colour with `<Icon name="star" size="xs">` in the accent.
