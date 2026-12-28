/* eslint-disable no-console */
// The proof of the custom design (₹199) before it goes on sale: ten made-up businesses, each designed twice from the
// same details and wishes, the ready-made design (the engine's own pick and its one call for the words) next to the
// custom one (from the wishes to the page on the site), in one HTML page with the AI cost of each.
//
// It spends real AI: a custom design stays within its budget (SHOWCASE_CUSTOM_BUDGET_INR, ₹130), a ready-made one costs a
// few rupees, and no business starts whose worst case would take the run past --cap. Run it only with the founder's yes,
// once the ready-made engine (showcase-builder/pick.ts, design.ts, write-words.ts) is merged, from the repository root:
//
//   npx tsx --tsconfig scripts/site-themes/tsconfig.json scripts/site-themes/showcase-custom-proof.ts --db <database> --spend
//
//   --db <name>      the database it writes to, as the control plane's pool names it: a check, never a choice
//   --spend          without it nothing is made: it says what it would make and the most it may spend
//   --only 2,7       some of the ten
//   --cap 1300       no business starts whose worst case would take the run past this many rupees
//   --choose 0|1     the opening built on, as the owner would choose (the first by default)
//   --out <folder>   where index.html and results.json go, outside the repository (~/showcase-custom-proof/<run>)
//   --relink <run>   new preview links (a draft's last a day) on a run's page, from its results.json; no AI
//
// Each business gets two draft sites of one made-up owner (showcase-proof@example.com): proof-<run>-<n>r wears the
// ready-made design; proof-<run>-<n>c starts as its copy and takes the custom design through the product's own steps
// (wishes, two openings, the chosen one built and looked at, "Use the new design"). The one step that is not the
// product's: the openings are not paid from a wallet but run on the design's budget, as every step after them does.
// Nothing is published. The look check takes pictures only where LOOK_CAMERA_URL reaches the app on this database.

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { config as loadEnv } from 'dotenv'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcaseBusiness } from '@/lib/showcase/types'
import type { Owner } from '@/lib/tenant-registry'
import type { FlowResult } from '@controller/lib/showcase-custom/flow'
import type { CustomDesign } from '@controller/lib/showcase-custom/types'

const OWNER_EMAIL = 'showcase-proof@example.com'
/** The most the ready-made side of one business may cost: its one words call, with room. */
const READY_WORST_INR = 10
const LIVE_DATABASES = new Set(['jeffi_stores'])
const WAIT_MS = 30 * 60_000

interface Wishes {
  text: string
  looks: string[]
  colours: string[]
  must?: string
  mustNot?: string
}
interface Business {
  business: ShowcaseBusiness
  services: string[]
  wishes: Wishes
}

const biz = (name: string, profession: string, city: string, state: string, about: string, hours: string, mail: string, services: string[], wishes: Wishes): Business => ({
  business: { name, profession, city, state, about, hours, email: `${mail}@example.com` },
  services,
  wishes,
})

// Made up, every one: no real business, person, phone number or picture.
const BUSINESSES: Business[] = [
  biz('Copper Kettle Tiffins', 'Home-style lunch boxes', 'Pune', 'Maharashtra', 'A small kitchen cooking vegetarian lunches the way they are made at home, packed every morning for people who work long days.', 'Monday to Saturday, 7 am to 2 pm', 'copperkettle', ['Daily veg tiffin', 'Weekly lunch plans', 'Office lunch boxes', 'Festive thalis'], { text: 'Busy office workers should see that the food is cooked like at home and start a weekly plan.', looks: ['crafted'], colours: ['#b45309'], must: 'How the weekly plan and the delivery work', mustNot: 'Restaurant-style fine dining photos' }),
  biz('Thread & Bloom Bridal Studio', 'Bridal makeup and mehendi', 'Jaipur', 'Rajasthan', 'Two artists who do bridal makeup, hair and mehendi, at the studio or at the venue, with a trial before the day.', 'By appointment', 'threadandbloom', ['Bridal makeup', 'Mehendi', 'Hair styling', 'Pre-bridal skin care'], { text: 'Brides should feel it is calm and personal, and book a trial.', looks: ['luxury'], colours: ['#9f1239', '#f5e6d3'], mustNot: 'Loud sale banners' }),
  biz('Kinara Physiotherapy', 'Physiotherapy clinic', 'Kochi', 'Kerala', 'A physiotherapy clinic for back and neck pain, sports injuries and recovery after surgery, with home visits for those who cannot travel.', 'Monday to Saturday, 8 am to 8 pm', 'kinaraphysio', ['Back and neck pain', 'Sports injuries', 'Rehab after surgery', 'Home visits'], { text: 'People in pain should trust us and ask for a first assessment.', looks: ['soft'], colours: ['#0f766e'], mustNot: 'Before-and-after body photos' }),
  biz('Spark Line Appliance Repair', 'Home appliance repair', 'Indore', 'Madhya Pradesh', "Technicians who repair washing machines, refrigerators, microwave ovens and water purifiers at the customer's home.", 'Every day, 9 am to 9 pm', 'sparkline', ['Washing machines', 'Refrigerators', 'Microwave ovens', 'Water purifiers'], { text: 'A household with a broken fridge should see that we come to the home, and ask for a visit.', looks: ['brutalist'], colours: ['#facc15', '#111827'], must: 'The kinds of appliances we repair' }),
  biz('Paper Lantern Stationers', 'Stationery and art supplies', 'Mysuru', 'Karnataka', 'A neighbourhood shop for school supplies, art materials and notebooks made to order, with gift wrapping at the counter.', 'Monday to Saturday, 10 am to 8 pm', 'paperlantern', ['School supplies', 'Art materials', 'Custom notebooks', 'Gift wrapping'], { text: 'Students and artists should want to come in and see what is new on the shelves.', looks: ['playful'], colours: ['#2563eb', '#f97316'] }),
  biz('Raga Room Music Classes', 'Music classes', 'Chennai', 'Tamil Nadu', 'Classes in Carnatic vocal, veena and keyboard for children and adults, at the studio or online.', 'Tuesday to Sunday, 4 pm to 8 pm', 'ragaroom', ['Carnatic vocal', 'Veena', 'Keyboard for beginners', 'Online classes'], { text: 'Parents should book a trial class for their child.', looks: ['editorial'], colours: ['#7c2d12'], mustNot: 'Exam results or rankings' }),
  biz('Marigold Event Décor', 'Wedding and event decoration', 'Lucknow', 'Uttar Pradesh', 'A decoration team for weddings, haldi and mehendi, birthdays and office events, from flowers and fabric to lights.', 'Every day, 10 am to 7 pm', 'marigolddecor', ['Wedding mandaps', 'Haldi and mehendi décor', 'Birthday parties', 'Office events'], { text: 'Families planning a wedding should see our style and ask for a quote.', looks: ['bazaar'], colours: ['#ea580c', '#be185d'] }),
  biz('Ledger Lane Accountants', 'Accounts and GST filing', 'Ahmedabad', 'Gujarat', 'Accountants for small shops and traders: GST returns, bookkeeping, income tax and registering a new business, explained in plain words.', 'Monday to Friday, 10 am to 6 pm', 'ledgerlane', ['GST returns', 'Bookkeeping', 'Income tax filing', 'Business registration'], { text: 'Small shop owners should feel we are easy to talk to, and send us their question.', looks: ['minimalist'], colours: ['#1e3a8a'], mustNot: 'Stock photos of handshakes' }),
  biz('Hill Fern Homestay', 'Homestay in the hills', 'Madikeri', 'Karnataka', 'A family home with garden rooms on a coffee estate, home-cooked meals and quiet walks through the plantation.', 'Check-in from noon', 'hillfern', ['Garden rooms', 'Home-cooked meals', 'Plantation walks', 'Bonfire evenings'], { text: 'Couples from the city should feel the quiet and ask for dates.', looks: ['glass'], colours: ['#166534'] }),
  biz('Roots Pottery Workshop', 'Pottery classes and handmade ceramics', 'Panaji', 'Goa', 'A small studio teaching wheel throwing and hand-building, and making plates, bowls and cups to order.', 'Wednesday to Sunday, 11 am to 7 pm', 'rootspottery', ['Weekend wheel classes', 'Hand-building workshops', 'Custom dinnerware', 'Studio sales'], { text: 'People looking for a weekend hobby should sign up for a class.', looks: ['poster'], colours: ['#c2410c'] }),
]

interface Side {
  siteId?: string
  slug?: string
  aiInr: number
  error?: string
}
interface Result {
  n: number
  name: string
  profession: string
  city: string
  wishes: Wishes
  ready: Side & { design?: string; colours?: string }
  custom: Side & { openings?: string[]; chosen?: number; openingsInr?: number; minutes?: number; look?: { checked: string; findings: number; repaired: number } | null }
  skipped?: string
}
interface Run {
  run: string
  at: string
  results: Result[]
}

const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100
const rupees = (n: number) => `₹${round2(n).toFixed(2)}`
const errText = (err: unknown) => ((err as Error)?.message || String(err)).slice(0, 300)
const why = (r: FlowResult) => (r.ok ? 'no design' : r.code)
const sleep = (ms: number) => new Promise(res => setTimeout(res, ms))
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

function args(argv: string[]) {
  const val = (name: string) => {
    const i = argv.indexOf(`--${name}`)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const only = (val('only') ?? '').split(',').map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= BUSINESSES.length)
  const choose = Number(val('choose') ?? 0)
  const cap = Number(val('cap') ?? 1300)
  return { db: val('db'), spend: argv.includes('--spend'), only: only.length ? [...new Set(only)].sort((a, b) => a - b) : BUSINESSES.map((_, i) => i + 1), cap: Number.isFinite(cap) && cap > 0 ? cap : 1300, choose: choose === 1 ? 1 : 0, out: val('out'), relink: val('relink') }
}

// After the environment is read: some modules take their hosts from it when they load.
async function load() {
  const flow = await import('@controller/lib/showcase-custom/flow')
  const store = await import('@controller/lib/showcase-custom/store')
  const { customEngine } = await import('@controller/lib/showcase-custom/engine')
  const { runOnBudget } = await import('@controller/lib/showcase-custom/money')
  const { customBudgetInr } = await import('@controller/lib/showcase-custom/switch')
  const { cleanWishes, wishesText } = await import('@controller/lib/showcase-custom/wishes')
  const { createShowcaseDraft, getShowcaseById } = await import('@/lib/showcase/store')
  const { emptyShowcaseContent } = await import('@/lib/showcase/types')
  const { controlPlanePool, findOrCreateOwner } = await import('@/lib/tenant-registry')
  const { mintPreview } = await import('@/lib/showcase/preview-token')
  const { getStudioSession } = await import('@controller/lib/site-studio/sessions')
  const { studioAiAvailable } = await import('@controller/lib/site-studio/http')
  return { ...flow, ...store, customEngine, runOnBudget, customBudgetInr, cleanWishes, wishesText, createShowcaseDraft, getShowcaseById, emptyShowcaseContent, controlPlanePool, findOrCreateOwner, mintPreview, getStudioSession, studioAiAvailable }
}
type Mods = Awaited<ReturnType<typeof load>>

type Made = { ok: true; site: ShowcaseSiteRow } | { ok: false; error: string }
interface ReadyMade {
  firstDesign(site: ShowcaseSiteRow, o: { wish?: string | null }): Promise<Made>
  useDesign(site: ShowcaseSiteRow, designId: string, o: { colours?: string | null }): Promise<Made>
  writeWords(site: ShowcaseSiteRow, o: { notes?: string | null }): Promise<Made>
  recipeOf(session: unknown): { id: string; colours: string } | null
}

// The ready-made engine of the showcase-site work, loaded by path: until it is merged this checkout has none.
async function readyMade(): Promise<ReadyMade | null> {
  const dir = path.resolve('controller-service/src/lib/showcase-builder')
  const mod = async (file: string): Promise<Record<string, unknown>> => {
    const at = path.join(dir, file)
    return existsSync(at) ? ((await import(pathToFileURL(at).href)) as Record<string, unknown>) : {}
  }
  const [pick, design, words] = await Promise.all([mod('pick.ts'), mod('design.ts'), mod('write-words.ts')])
  const fns = { firstDesign: pick.firstDesign, useDesign: design.useDesign, recipeOf: design.recipeOf, writeWords: words.writeWords }
  return Object.values(fns).every(f => typeof f === 'function') ? (fns as unknown as ReadyMade) : null
}

async function siteOf(m: Mods, id: string): Promise<ShowcaseSiteRow> {
  const site = await m.getShowcaseById(id)
  if (!site) throw new Error('the site is gone')
  return site
}

// The two openings, as the worker makes them (worker.ts runOpenings) but on the design's budget instead of a payment.
async function makeOpenings(m: Mods, id: string, site: ShowcaseSiteRow): Promise<number> {
  const worker = randomUUID()
  const d = await m.move(id, { from: ['wishes'], to: 'openings', by: 'free', worker, attempts: 'next', set: { error: null, custom: { openings: [], tries: 1 } } })
  if (!d) throw new Error('the design was not waiting for its openings')
  const beat = setInterval(() => void m.heartbeat(id, worker).catch(() => {}), 60_000)
  try {
    const made = await m.runOnBudget(d, () => m.customEngine.openings(d, site))
    if (made.openings.length < 2) throw new Error('two openings were not made')
    const next = await m.move(id, { from: ['openings'], to: 'choose', by: worker, worker: null, set: { custom: { openings: made.openings.slice(0, 2), plan: made.plan, brief: made.brief, answers: made.answers }, error: null } })
    if (!next) throw new Error('the openings were not saved')
    return next.spentInr
  } catch (err) {
    await m.move(id, { from: ['openings'], to: 'failed', by: worker, worker: null, set: { error: 'openings_failed' } }).catch(() => null)
    throw err
  } finally {
    clearInterval(beat)
  }
}

// The chosen opening built and looked at by the product's worker; a stage it let go of goes on as at the owner's next look.
async function settled(m: Mods, id: string, siteId: string): Promise<CustomDesign> {
  const end = Date.now() + WAIT_MS
  let was = ''
  for (;;) {
    const d = await m.getCustom(id)
    if (!d) throw new Error('the design is gone')
    if (d.stage !== was) console.log(`    ${(was = d.stage)} · AI ${rupees(d.spentInr)} so far`)
    if (!['building', 'checking'].includes(d.stage) || Date.now() > end) return d
    if (!d.working) await m.customState(await siteOf(m, siteId))
    await sleep(5_000)
  }
}

async function customDesign(m: Mods, owner: Owner, siteId: string, wishes: Wishes, choose: number, r: Result) {
  const started = await m.startCustom(owner, await siteOf(m, siteId))
  if (!started.ok || !started.design) throw new Error(`not started (${why(started)})`)
  const saved = await m.saveCustomWishes(await siteOf(m, siteId), wishes)
  if (!saved.ok || !saved.design) throw new Error(`wishes not saved (${why(saved)})`)
  const id = saved.design.id
  r.custom.openingsInr = round2(await makeOpenings(m, id, await siteOf(m, siteId)))
  console.log(`    two openings · AI ${rupees(r.custom.openingsInr)}`)
  const chose = await m.chooseOpening(await siteOf(m, siteId), choose)
  if (!chose.ok) throw new Error(`opening not chosen (${why(chose)})`)
  const d = await settled(m, id, siteId)
  if (d.stage !== 'ready') throw new Error(d.stage === 'failed' ? `failed (${d.error})` : `still ${d.stage} after ${WAIT_MS / 60_000} minutes`)
  const took = await m.useNewDesign(owner, await siteOf(m, siteId))
  if (!took.ok) throw new Error(`not put on the site (${why(took)})`)
  const after = (await m.getCustom(id)) ?? d
  const look = after.custom.look
  Object.assign(r.custom, {
    openings: (after.custom.openings ?? []).map(o => o.name),
    chosen: after.custom.chosen,
    look: look ? { checked: look.checked, findings: look.findings.length, repaired: look.repaired.length } : null,
  })
}

async function prove(m: Mods, ready: ReadyMade, owner: Owner, run: string, n: number, b: Business, choose: number): Promise<Result> {
  const r: Result = { n, name: b.business.name, profession: b.business.profession ?? '', city: b.business.city ?? '', wishes: b.wishes, ready: { aiInr: 0 }, custom: { aiInr: 0 } }
  const asked = m.wishesText(m.cleanWishes(b.wishes))

  // The ready-made design: the engine's pick for these details and wishes, then its words, as the portal makes them.
  const made = await m.createShowcaseDraft({ ownerId: owner.id, slug: `proof-${run}-${n}r`, business: b.business, content: { ...m.emptyShowcaseContent(), services: b.services.map(title => ({ title })) } })
  if (!made.ok) throw new Error(`site not made: ${made.error}`)
  Object.assign(r.ready, { siteId: made.site.id, slug: made.site.slug })
  try {
    const picked = await ready.firstDesign(made.site, { wish: asked })
    const words = picked.ok ? await ready.writeWords(await siteOf(m, made.site.id), { notes: asked }) : picked
    if (!words.ok) r.ready.error = words.error
  } catch (err) {
    r.ready.error = errText(err)
  }
  const session = await m.getStudioSession(owner.id, 'showcase', made.site.id)
  const recipe = ready.recipeOf(session)
  r.ready.aiInr = round2(Number(session?.spent_inr ?? 0))
  if (recipe) Object.assign(r.ready, { design: recipe.id, colours: recipe.colours })
  else r.ready.error ??= 'no ready-made design was worn'
  console.log(`  ready-made: ${recipe?.id ?? 'none'} · AI ${rupees(r.ready.aiInr)}${r.ready.error ? ` · ${r.ready.error}` : ''}`)
  if (r.ready.error || !recipe) {
    r.custom.error = 'the ready-made site it starts from was not made'
    return r
  }

  // The custom design on a copy of that site, as an owner with the ready-made site would order it.
  const shown = await siteOf(m, made.site.id)
  const copy = await m.createShowcaseDraft({ ownerId: owner.id, slug: `proof-${run}-${n}c`, business: shown.business, content: shown.content, page: shown.page, theme: shown.theme })
  if (!copy.ok) {
    r.custom.error = `site not made: ${copy.error}`
    return r
  }
  Object.assign(r.custom, { siteId: copy.site.id, slug: copy.site.slug })
  const t0 = Date.now()
  try {
    const worn = await ready.useDesign(copy.site, recipe.id, { colours: recipe.colours })
    if (!worn.ok) throw new Error(`the copy did not wear the ready-made design: ${worn.error}`)
    await customDesign(m, owner, copy.site.id, b.wishes, choose, r)
  } catch (err) {
    r.custom.error = errText(err)
  }
  r.custom.aiInr = round2((await m.latestCustom(copy.site.id))?.spentInr ?? 0)
  r.custom.minutes = Math.round((Date.now() - t0) / 6_000) / 10
  console.log(`  custom: AI ${rupees(r.custom.aiInr)} · ${r.custom.minutes} min${r.custom.error ? ` · ${r.custom.error}` : ''}`)
  return r
}

const swatch = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? `<span class="sw" style="background:${c}"></span>` : '')

function frame(side: Side, links: Map<string, string>, title: string): string {
  if (side.error) return `<div class="none">Not made: ${esc(side.error)}</div>`
  const url = side.siteId ? links.get(side.siteId) : undefined
  return url ? `<div class="frame"><iframe src="${esc(url)}" loading="lazy" title="${esc(title)}"></iframe></div>` : '<div class="none">No preview link: run with --relink</div>'
}

const open = (side: Side, links: Map<string, string>) => {
  const url = !side.error && side.siteId ? links.get(side.siteId) : undefined
  return url ? ` · <a href="${esc(url)}" target="_blank" rel="noopener">open</a>` : ''
}

function page(data: Run, links: Map<string, string>, until: string | null): string {
  const made = data.results.filter(r => !r.skipped)
  const sum = (f: (r: Result) => number) => round2(made.reduce((t, r) => t + f(r), 0))
  const [ready, custom] = [sum(r => r.ready.aiInr), sum(r => r.custom.aiInr)]
  const avg = (t: number) => (made.length ? rupees(t / made.length) : '–')
  const lookText = (l: Result['custom']['look']) => (l ? `${l.checked === 'pictures' ? 'in pictures' : 'from the code'}, ${l.findings} found, ${l.repaired} repaired` : 'none')
  const rows = data.results
    .map(r => `<tr><td>${r.n}</td><td><a href="#b${r.n}">${esc(r.name)}</a></td>${r.skipped ? `<td colspan="5">Not made: ${esc(r.skipped)}</td>` : `<td>${esc(r.ready.design ?? r.ready.error ?? '')}</td><td class="n">${rupees(r.ready.aiInr)}</td><td class="n">${rupees(r.custom.aiInr)}</td><td class="n">${r.custom.minutes ?? '–'} min</td><td>${esc(r.custom.error ? `not made: ${r.custom.error}` : lookText(r.custom.look))}</td>`}</tr>`)
    .join('\n')
  const sections = data.results
    .map(r => {
      const w = r.wishes
      const head = `<h2 id="b${r.n}">${r.n}. ${esc(r.name)} <small>${esc(r.profession)} · ${esc(r.city)}</small></h2>`
      if (r.skipped) return `<section>${head}<p>Not made: ${esc(r.skipped)}</p></section>`
      const wishes = [esc(w.text), w.looks.length && `look: ${esc(w.looks.join(', '))}`, w.colours.length && `colours: ${w.colours.map(swatch).join('')}`, w.must && `must: ${esc(w.must)}`, w.mustNot && `must not: ${esc(w.mustNot)}`].filter(Boolean).join(' · ')
      const names = r.custom.openings ?? []
      const chosen = r.custom.chosen !== undefined && names[r.custom.chosen] ? `“${esc(names[r.custom.chosen])}”, chosen of ${names.map(o => `“${esc(o)}”`).join(' and ')} · ` : ''
      return `<section>${head}<p><b>Wishes:</b> ${wishes}</p><div class="pair">
<figure><figcaption><b>Ready-made, free:</b> ${esc(r.ready.design ?? '')} in ${esc(r.ready.colours ?? '')} · AI ${rupees(r.ready.aiInr)}${open(r.ready, links)}</figcaption>${frame(r.ready, links, `${r.name}, ready-made`)}</figure>
<figure><figcaption><b>Custom, ₹199:</b> ${chosen}AI ${rupees(r.custom.aiInr)} (openings ${rupees(r.custom.openingsInr ?? 0)}) · ${r.custom.minutes ?? '–'} min · look check ${esc(lookText(r.custom.look))}${open(r.custom, links)}</figcaption>${frame(r.custom, links, `${r.name}, custom`)}</figure>
</div></section>`
    })
    .join('\n')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Custom design next to the ready-made one · ${esc(data.run)}</title>
<style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c1917;background:#fafaf9}
body{margin:0 auto;max-width:1400px;padding:24px}h1{font-size:22px;margin:0 0 6px}h2{font-size:18px;margin:36px 0 4px}h2 small{font-weight:400;color:#57534e}
p{margin:4px 0;line-height:1.5}code{font-size:13px}.bar{position:sticky;top:0;z-index:1;display:flex;gap:8px;padding:8px 0;background:#fafaf9}
button{font:inherit;padding:4px 12px;border:1px solid #d6d3d1;border-radius:6px;background:#fff;cursor:pointer}button[aria-pressed=true]{background:#1c1917;color:#fff}
table{border-collapse:collapse;width:100%;margin:12px 0;font-size:14px}th,td{border-bottom:1px solid #e7e5e4;padding:6px 8px;text-align:left;vertical-align:top}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:8px}figure{margin:0}figcaption{min-height:3em;margin-bottom:6px;font-size:13px;color:#44403c}
.frame{height:760px;overflow:hidden;border:1px solid #d6d3d1;border-radius:8px;background:#fff}.frame iframe{display:block;border:0;transform-origin:0 0}
.none{display:grid;place-items:center;height:120px;border:1px dashed #d6d3d1;border-radius:8px;color:#78716c;font-size:14px}
.sw{display:inline-block;width:12px;height:12px;margin-left:4px;border:1px solid #0003;border-radius:3px;vertical-align:-1px}@media (max-width:800px){.pair{grid-template-columns:1fr}}
</style></head><body>
<h1>The custom design (₹199) next to the ready-made one (free)</h1>
<p>Run ${esc(data.run)}, ${esc(data.at)}: ${made.length} made-up businesses, each designed twice from the same details and wishes. AI in all ${rupees(ready + custom)}: ready-made ${rupees(ready)} (${avg(ready)} each), custom ${rupees(custom)} (${avg(custom)} each).</p>
<p>The pages are draft sites, never published.${until ? ` Their links work until ${esc(until)};` : ''} <code>--relink ${esc(data.run)}</code> makes new ones without AI.</p>
<div class="bar"><button data-w="390">Phone</button><button data-w="1280">Computer</button></div>
<table><tr><th>#</th><th>Business</th><th>Ready-made design</th><th>Its AI</th><th>Custom AI</th><th>Time</th><th>Look check</th></tr>
${rows}</table>
${sections}
<script>
const frames=[...document.querySelectorAll('.frame')];let w=390
function fit(){for(const f of frames){const i=f.firstElementChild,s=Math.min(1,f.clientWidth/w);i.style.width=w+'px';i.style.height=f.clientHeight/s+'px';i.style.transform='scale('+s+')'}
document.querySelectorAll('[data-w]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.w===w)))}
document.querySelectorAll('[data-w]').forEach(b=>b.addEventListener('click',()=>{w=+b.dataset.w;fit()}));addEventListener('resize',fit);fit()
</script></body></html>
`
}

// The page with fresh preview links of every site that was made (a token per site: never printed).
async function writePage(m: Mods, out: string, data: Run): Promise<void> {
  const links = new Map<string, string>()
  let until: number | null = null
  for (const r of data.results) {
    for (const side of [r.ready, r.custom]) {
      if (side.error || !side.siteId) continue
      const p = await m.mintPreview(side.siteId).catch(() => null)
      if (!p) continue
      links.set(side.siteId, p.url)
      const t = Date.parse(p.expiresAt)
      if (Number.isFinite(t)) until = until === null ? t : Math.min(until, t)
    }
  }
  const when = until === null ? null : new Date(until).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
  writeFileSync(path.join(out, 'index.html'), page(data, links, when))
  console.log(`Wrote ${path.join(out, 'index.html')}${when ? ` (links work until ${when})` : ''}`)
}

async function main() {
  if (!existsSync('controller-service/src/lib/showcase-custom/flow.ts')) throw new Error('Run it from the repository root.')
  const a = args(process.argv.slice(2))
  loadEnv({ path: '.env.local' })
  loadEnv()
  process.env.SHOWCASE_CUSTOM_DESIGN = 'true'
  const m = await load()
  const run = a.relink ?? new Date().toISOString().slice(2, 16).replace(/[-:T]/g, '')
  const out = path.resolve(a.out ?? path.join(homedir(), 'showcase-custom-proof', run))
  const inside = path.relative(process.cwd(), out)
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) throw new Error('--out must be outside the repository: the page holds preview links.')
  // The openings may use all of a design's budget, as when the owner pays for them.
  const worst = m.customBudgetInr() + READY_WORST_INR
  if (!a.spend && !a.relink) {
    console.log(`It would make ${a.only.length} of the ten made-up businesses, each a ready-made and a custom design (5 to 10 minutes each).`)
    console.log(`At most ${rupees(Math.min(a.cap, a.only.length * worst))} of AI: up to ${rupees(worst - READY_WORST_INR)} per custom design, ${rupees(READY_WORST_INR)} per ready-made one, never past --cap ${rupees(a.cap)}.`)
    console.log('Nothing was made. With the founder’s yes, run it again with --db <database> --spend.')
    return
  }

  const { rows } = await m.controlPlanePool().query<{ name: string }>('SELECT current_database() AS name')
  const db = rows[0]?.name ?? ''
  if (!a.db || a.db !== db) throw new Error(`--db must name the database it writes to (${db}).`)
  if (LIVE_DATABASES.has(db)) throw new Error('Not on the live database.')
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set: the page could not link the sites. Nothing was spent.')
  mkdirSync(out, { recursive: true })
  if (a.relink) {
    const file = path.join(out, 'results.json')
    if (!existsSync(file)) throw new Error(`No results.json in ${out}: give the run's folder with --out.`)
    await writePage(m, out, JSON.parse(readFileSync(file, 'utf8')) as Run)
    return
  }

  const ready = await readyMade()
  if (!ready) throw new Error('The ready-made engine (showcase-builder/pick.ts, design.ts, write-words.ts) is not in this checkout: merge it first. Nothing was spent.')
  if (!(await m.studioAiAvailable({ fresh: true }))) throw new Error('Claude is not answering through the gateway. Nothing was spent.')
  const owner = await m.findOrCreateOwner(OWNER_EMAIL, 'Showcase proof')
  const data: Run = { run, at: new Date().toISOString(), results: [] }
  let spent = 0
  // Businesses that stopped with what they spent unknown: counted at their worst case.
  let unsure = 0
  let stop: string | null = null
  for (const n of a.only) {
    const b = BUSINESSES[n - 1]
    const base = { n, name: b.business.name, profession: b.business.profession ?? '', city: b.business.city ?? '', wishes: b.wishes, ready: { aiInr: 0 }, custom: { aiInr: 0 } }
    if (!stop && spent + (unsure + 1) * worst > a.cap) stop = `its worst case would take the run past ${rupees(a.cap)}`
    if (!stop && !(await m.studioAiAvailable({ fresh: true }))) stop = 'Claude stopped answering through the gateway'
    if (stop) {
      data.results.push({ ...base, skipped: stop })
      continue
    }
    console.log(`${n}/${BUSINESSES.length} ${b.business.name}`)
    let r: Result
    try {
      r = await prove(m, ready, owner, run, n, b, a.choose)
      spent = round2(spent + r.ready.aiInr + r.custom.aiInr)
    } catch (err) {
      r = { ...base, skipped: errText(err) }
      unsure++
    }
    data.results.push(r)
    // After every business, so a run that stops keeps what it made (--relink writes its page).
    writeFileSync(path.join(out, 'results.json'), JSON.stringify(data, null, 2))
  }
  writeFileSync(path.join(out, 'results.json'), JSON.stringify(data, null, 2))
  console.log(`AI spent: ${rupees(spent)}${unsure ? `, and up to ${rupees(unsure * worst)} on ${unsure} that stopped early` : ''}`)
  await writePage(m, out, data)
}

main().then(
  () => process.exit(0),
  err => {
    console.error(errText(err))
    process.exit(1)
  }
)
