/* eslint-disable no-console */
// Showcase sites of ten made-up shops (and a second sweet shop in the other sweets design), each with the page the
// generator picks for its kind from a name, a kind and a place, as a lead gives them; live at site-<slug>.localhost.
// What the build adds is written here without AI: three services, questions, a story and stock pictures.
// Pictures: Pexels photos at the address a real site keeps them (our CDN's stock/pexels-<id>.webp, the only host the
// page allows, which also earns the credit line); shoot-showcase.mjs serves each from its fixed Pexels address.
import fs from 'node:fs'
import path from 'node:path'
import type { Pool } from 'pg'

type Row = Record<string, unknown>
interface Helpers { add: (t: string, rows: Row[]) => Promise<void>; id: (n: number) => string; J: (v: unknown) => string; ago: (d: number) => Date; extra: (what: string, f: () => Promise<unknown>) => Promise<void>; pool: Pool }

const CDN = 'https://dm9rri2wgl1e.cloudfront.net/stock'
const P = (photo: number, name: string, who: string) => ({ photo, name, who })
type Photo = ReturnType<typeof P>
const GK = ['Gaurav Kumar', 'gaurav-kumar-1281378'] as const
const AP = ['Andrea Piacquadio', 'olly'] as const
const TM = ['Tima Miroshnichenko', 'tima-miroshnichenko'] as const
const DM = ['David Mosquera', 'sie7e'] as const

const PHOTOS: Record<string, Photo[]> = {
  sweets: [P(18488316, ...GK), P(18488311, ...GK), P(18488320, ...GK), P(18488306, ...GK), P(8819843, 'Yan Krukau', 'yankrukov')],
  bakery: [P(29380150, 'Valeria Boltneva', 'valeriya'), P(12115321, 'Alyona Pastukhova', 'detraque'), P(29307618, 'bynamnamnam', 'bynamnamnam-43716305'), P(3341067, 'Lisa Fotios', 'fotios-photos'), P(18946615, 'Rosie C', 'rosie-c-94104461')],
  salon: [P(29189919, ...DM), P(7984818, 'Antoni Shkraba', 'shkrabaanthony'), P(3993312, 'cottonbro studio', 'cottonbro'), P(29189945, ...DM)],
  clinic: [P(4173251, 'Gustavo Fring', 'gustavo-fring'), P(14558557, 'Imad Clicks', 'imadclicks'), P(8376307, ...TM), P(4989130, 'Ivan S', 'ivan-s')],
  garage: [P(3822843, ...AP), P(3806255, ...AP), P(5252118, 'Shandy Galicia', 'shandy-galicia-3514887'), P(3855231, ...AP), P(11536993, 'ali huzeyfe ermiş', 'ali-huzeyfe-ermis-194760225')],
  tuition: [P(6929183, 'Polina Tankilevitch', 'polina-tankilevitch'), P(35745569, 'Ahmet Kurt', 'ahmetkurt'), P(5311406, 'kaboompics', 'karola-g'), P(8472987, 'MART PRODUCTION', 'mart-production')],
  jeweller: [P(31772511, 'Anku Nijjar', 'ankunijjar'), P(28939437, 'Naresh Babu', 'naresh99'), P(5043048, 'Shaantanu Bhatt', 'shaantanu-bhatt-941724'), P(37485315, 'Kunal Lakhotia', 'kunal-lakhotia-781256899'), P(22839359, 'Himanshu soni', 'silverjohny')],
  hardware: [P(16472137, 'T6 Adventures', 't6adventures'), P(5853928, 'Antoni Shkraba', 'shkrabaanthony'), P(19240573, 'Vladimir Srajber', 'vladimirsrajber'), P(29151932, 'Zeynep Sude Emek', 'zeynep-sude-emek-193601188')],
  caterer: [P(36916402, 'Misbaa eri', 'misbaa-eri-426041722'), P(33419108, 'Mad Knoxx Deluxe', 'madknoxxdeluxe'), P(30203310, 'Nosh Caterers', 'nosh-caterers-2148640437')],
  tailor: [P(6766229, ...TM), P(34424048, 'snazzy Photography', 'snazzy-photography-2155042261'), P(17833394, 'Chalo Garcia', 'photosbychalo'), P(8030156, 'Los Muertos Crew', 'cristian-rojas'), P(2974110, 'Wallace Chuck', 'chuck')],
}

interface Shop { n: number; slug: string; name: string; profession: string; city: string; photos: Photo[]; services: [string, string][]; faqs: [string, string][]; story: string }
const shop = (n: number, slug: string, name: string, profession: string, city: string, photos: Photo[], services: [string, string][], faqs: [string, string][], story: string): Shop => ({ n, slug, name, profession, city, photos, services, faqs, story })

const SHOPS: Shop[] = [
  shop(0, 'lakshmi-sweets', 'Lakshmi Sweets', 'Sweet shop', 'Madurai', PHOTOS.sweets,
    [['Milk sweets', 'Peda, kalakand and barfi made fresh each morning.'], ['Festival boxes', 'Mixed boxes for Diwali, weddings and gifts.'], ['Savouries', 'Mixture, murukku and ribbon pakoda by the kilo.']],
    [['Do you take orders for weddings?', 'Yes. Tell us the date and how many boxes, a week ahead if you can.'], ['Are your sweets made with ghee?', 'Our milk sweets are made with pure ghee.']],
    'Lakshmi Sweets makes milk sweets, festival boxes and savouries in Madurai.'),
  shop(1, 'daily-crust', 'Daily Crust', 'Bakery', 'Chennai', PHOTOS.bakery,
    [['Fresh bread', 'Sandwich loaves, buns and brown bread out of the oven every morning.'], ['Cakes', 'Birthday and celebration cakes made to order.'], ['Puffs and snacks', 'Veg puffs, egg puffs and cookies for tea time.']],
    [['Can I order a cake for tomorrow?', 'Yes, order by evening and pick it up the next day.'], ['Do you make eggless cakes?', 'Yes, ask for eggless when you order.']],
    'Daily Crust is a neighbourhood bakery in Chennai, baking bread, cakes and snacks every day.'),
  shop(2, 'glow-studio', 'Glow Studio', 'Beauty parlour', 'Coimbatore', PHOTOS.salon,
    [['Hair cut and styling', 'Cuts, blow-dry and styling for every occasion.'], ['Hair colour', 'Global colour, highlights and root touch-ups.'], ['Bridal makeup', 'Makeup and hair for the bride and her family.']],
    [['Do I need to book ahead?', 'Walk-ins are welcome; bridal makeup needs a booking.'], ['Do you come home for bridal makeup?', 'Yes, ask us about the day and the place.']],
    'Glow Studio is a beauty parlour in Coimbatore for hair, colour and bridal makeup.'),
  shop(3, 'care-point-clinic', 'Care Point', 'Medical clinic', 'Tiruchi', PHOTOS.clinic,
    [['General consultation', 'Fever, cough, BP and sugar checks with the doctor.'], ['Health check-ups', 'Simple check-ups for the family, by appointment.'], ['Follow-up visits', 'Review of reports and medicines after treatment.']],
    [['Do I need an appointment?', 'Walk in during clinic hours, or call to book a time.'], ['Is there a lab here?', 'Samples are collected here and reports come the same day.']],
    'Care Point is a family clinic in Tiruchi for everyday health care and check-ups.'),
  shop(4, 'speed-motors', 'Speed Motors', 'Two wheeler service', 'Salem', PHOTOS.garage,
    [['General service', 'Oil change, brakes, chain and a full check of your bike.'], ['Engine repair', 'Engine work for scooters and motorcycles of every make.'], ['Puncture and tyres', 'Puncture repair and new tyres while you wait.']],
    [['How long does a service take?', 'Most bikes are ready the same day.'], ['Do you pick up the bike?', 'Yes, in the town; ask us when you call.']],
    'Speed Motors services and repairs scooters and motorcycles in Salem.'),
  shop(5, 'bright-minds-tuition', 'Bright Minds', 'Tuition centre', 'Bengaluru', PHOTOS.tuition,
    [['School tuition', 'Maths, science and English for middle and high school.'], ['Board exam coaching', 'Revision and practice papers before the board exams.'], ['Spoken English', 'Small groups for speaking with confidence.']],
    [['How many students are in a batch?', 'Small batches, so every student gets attention.'], ['Can I join in the middle of the year?', 'Yes, we help new students catch up.']],
    'Bright Minds is a tuition centre in Bengaluru for school subjects and board exams.'),
  shop(6, 'swarna-jewellers', 'Swarna Jewellers', 'Jewellery shop', 'Kochi', PHOTOS.jeweller,
    [['Gold jewellery', 'Necklaces, bangles and chains in hallmarked gold.'], ['Bridal sets', 'Temple and kundan sets for the wedding day.'], ['Custom designs', 'Jewellery made to your own design.']],
    [['Is your gold hallmarked?', 'Yes, all our gold jewellery is hallmarked.'], ['Do you exchange old gold?', 'Yes, bring your old gold and we will weigh it in front of you.']],
    'Swarna Jewellers is a jewellery shop in Kochi for gold, bridal sets and custom designs.'),
  shop(7, 'builders-corner', 'Builders Corner', 'Hardware store', 'Hyderabad', PHOTOS.hardware,
    [['Tools', 'Hand tools and power tools for home and site work.'], ['Fasteners', 'Screws, bolts, nails and anchors in every size.'], ['Plumbing and electricals', 'Pipes, fittings, wires and switches.']],
    [['Do you deliver to the site?', 'Yes, for bulk orders in the city.'], ['Can contractors buy in bulk?', 'Yes, ask us for a bulk price.']],
    'Builders Corner is a hardware store in Hyderabad for tools, fasteners and fittings.'),
  shop(8, 'annam-caterers', 'Annam Caterers', 'Caterer', 'Pune', PHOTOS.caterer,
    [['Wedding catering', 'Full meals and buffets for weddings and receptions.'], ['Party orders', 'Food for birthdays, house warmings and get-togethers.'], ['Office lunches', 'Daily or one-time lunch for teams.']],
    [['How early should we book?', 'For weddings, a month ahead; for parties, a week.'], ['Do you serve at the venue?', 'Yes, our team sets up and serves at your venue.']],
    'Annam Caterers cooks for weddings, parties and offices in Pune.'),
  shop(9, 'fine-stitch-tailor', 'Fine Stitch', 'Tailor', 'Mysuru', PHOTOS.tailor,
    [['Blouse stitching', 'Blouses stitched to your measure, with lining and designs.'], ['Alterations', 'Fitting, length and size changes for any dress.'], ['Men\u2019s tailoring', 'Shirts, trousers and kurtas made to fit.']],
    [['How long does stitching take?', 'Usually a week; tell us if you need it sooner.'], ['Can I bring my own cloth?', 'Yes, bring your cloth and a sample if you have one.']],
    'Fine Stitch is a tailor in Mysuru for blouses, alterations and men\u2019s wear.'),
  shop(10, 'madhuram-sweets', 'Madhuram Sweets', 'Sweet shop', 'Thanjavur', [...PHOTOS.sweets].reverse(),
    [['Ghee sweets', 'Mysore pak, laddu and halwa made in ghee.'], ['Gift boxes', 'Boxes of sweets for festivals and functions.'], ['Hot snacks', 'Samosa, bajji and murukku every evening.']],
    [['Do you send sweets for functions?', 'Yes, order a few days ahead and we pack them in boxes.'], ['Can I choose the sweets in a box?', 'Yes, pick the sweets you like.']],
    'Madhuram Sweets makes ghee sweets and snacks in Thanjavur.'),
]

const url = (p: Photo) => `${CDN}/pexels-${p.photo}.webp`
const credit = (p: Photo) => ({ name: p.name, url: `https://www.pexels.com/@${p.who}/`, source: 'pexels', pageUrl: `https://www.pexels.com/photo/${p.photo}/` })

export default async function seedShowcase({ add, id, J, ago, extra }: Helpers) {
  const { cleanContent } = await import('@/lib/showcase/clean')
  const { emptyShowcaseContent } = await import('@/lib/showcase/types')
  const { freshPage, READING } = await import('@/lib/showcase/words')
  const { showcaseDesign } = await import('@/lib/site/themes/showcase')
  const { LOOK_PALETTES } = await import('@/lib/site/themes/showcase/palettes')
  const { pickDesign, siteKind } = await import('@controller/lib/showcase-builder/pick')
  const { businessKind, drawDesign, siteTrade, whatItHas } = await import('@controller/lib/showcase-builder/design')
  const shots: Row[] = []
  let sweets = ''
  for (const s of SHOPS)
    await extra(`showcase ${s.slug}`, async () => {
      const full = s.n % 2 === 0
      const business = { name: s.name, profession: s.profession, city: s.city, phone: `98765 432${10 + s.n}`, ...(full ? { address: `${12 + s.n} Sample Street, Example Nagar`, hours: 'Mon to Sat, 9 am to 8 pm' } : {}) }
      const pictures = [...s.photos.slice(3), ...s.photos].slice(0, 3)
      const content = cleanContent({
        ...emptyShowcaseContent(),
        // A build leaves a card without a picture when none shows the item itself (savouries in a sweet shop).
        services: s.services.map(([title, description], i) => (/savour|snack/i.test(title) ? { title, description, ai: true } : { title, description, image: url(s.photos[i]), credit: credit(s.photos[i]), ai: true })),
        faqs: s.faqs.map(([q, a]) => ({ q, a, ai: true })),
        pictures: pictures.map(p => ({ image: url(p), alt: s.profession, credit: credit(p) })),
        words: { story_text: s.story },
      })
      const site = { id: id(1200 + s.n), business, content, country: 'IN' } as never as Parameters<typeof drawDesign>[0]
      const has = [...new Set([...whatItHas(site), 'photo', 'photos3'] as const)]
      const o = { trade: siteTrade(site), business: businessKind(site), has, kind: siteKind(site), seed: site.id }
      let pick = pickDesign(o)
      // The second sweet shop wears the other sweets design.
      if (s.n === 10 && sweets) {
        const other = sweets === 'bazaar-sweets' ? 'crafted-sweets' : 'bazaar-sweets'
        pick = pickDesign({ ...o, avoid: LOOK_PALETTES[showcaseDesign(sweets)!.look].map(p => ({ design: sweets, colours: p.id })) })
        if (pick.design !== other) pick = { design: other, colours: LOOK_PALETTES[showcaseDesign(other)!.look][0].id }
      }
      if (s.n === 0) sweets = pick.design
      const drawn = await drawDesign(site, { id: pick.design, colours: pick.colours }, true)
      if (!drawn) throw new Error(`${pick.design}: no page`)
      // What publishing does (publish.ts, markReading): the words read as the page was drawn.
      if (!freshPage(drawn.page as never)) throw new Error(`${pick.design}: drawn without the mark of a new page`)
      content.words = { ...content.words, reading: READING }
      await add('showcase_sites', [{
        id: site.id, tenant_id: id(214), owner_id: id(204), slug: s.slug, status: 'live', business: J(business), content: J(content),
        page: J(drawn.page), theme: J(drawn.theme), paid_until: ago(-60), trial_ends_at: ago(-30), published_at: ago(1), renew: true, created_at: ago(2),
      }])
      const design = showcaseDesign(pick.design)!
      shots.push({ slug: s.slug, name: s.name, kind: s.profession, kindId: o.business.id, design: design.id, designName: design.name, look: design.look, colours: pick.colours })
      console.log(`showcase ${s.slug}: ${o.business.id} → ${design.id} (${design.name}, ${pick.colours})`)
    })
  // shoot-showcase.mjs labels its sheet from this.
  const out = path.join('infra', 'tests', 'ui-output', 'showcase-shops.json')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, J(shots))
}
