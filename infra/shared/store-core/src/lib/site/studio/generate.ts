import { normalizeDoc, validateDoc, type Block, type PageDoc, type PageKey } from '@jeffi/site-blocks'
import type { AiChatMessage } from '@/lib/shared/ai-client'
import { siteRegistry } from '../blocks'
import { CODE_SECTION, ONCE_COMPONENTS, checkPageParts, compileSection, countComponent, type CompiledSection } from '../code/compile'
import { deadClasses } from '../code/css'
import { CARD_PAGE } from '../code/ast'
import { CARD_KEY } from '../card'
import { chat, StudioAiDownError, StudioBudgetError, studioBudgetLeft } from './ai'
import { SECTION_MAX_TOKENS } from './cost'
import { codeBlock, libraryAllowed, libraryCard, librarySections, showcaseSection } from './fallback'
import { partsFor } from './library'
import { plannedPage, replanPage } from './plan'
import { replanShowcase } from './plan-showcase'
import { cardLint, studioLint } from './lint'
import { cardSystem, cardUser, repairText, sectionSystem, sectionUser, tweakUser } from './prompts'
import { wordsIn } from './place'
import type { PlannedPage, PlannedSection, StudioCtx, StudioEvent } from './types'
// Ready-made theme generation only (infra/scripts/site-themes): both are empty outside its template mode.
import { templateLint, templateMode, templateRules } from '../themes/template-rules'

// Page generation: every planned section is its own agent. It writes the section as TSX, the code engine compiles it
// and, when the compiler or the lint finds problems, it goes back with them for repair (two rounds); a section that
// still fails gets one fresh try. What the AI could not write (or what the page's budget no longer covers) takes a
// ready-made section in the owner's nearest style (fallback.ts); one no ready-made section can stand for is skipped.
// Parts the page needs that no section kept get a library section that holds them, else a plain fallback section, so
// the page always works.

const REPAIRS = 2
const MAX_TOKENS = SECTION_MAX_TOKENS
/** The product card is one small component. */
const CARD_TOKENS = 2500
/** A failed section is tried once more, from scratch, while its page has this much (₹) left. */
const RETRY_MIN_INR = 15

const envLanes = (name: string, d: number) => {
  const n = Math.floor(Number(process.env[name]))
  return n >= 1 ? n : d
}
/** Sections written at once: wide on the home page and a Showcase's one page, narrow on the rest (they run side by side). */
const lanesFor = (p: PlannedPage) => (p.page === 'home' || p.page === 'showcase' ? envLanes('SITE_STUDIO_CONCURRENCY', 6) : envLanes('SITE_STUDIO_PAGE_LANES', 2))

export { CODE_SECTION }

/** The TSX component in a model reply: the fenced block, else from the first export/function/JSX on; imports dropped. */
export function extractTsx(raw: string): string | null {
  const fenced = [...raw.matchAll(/```(?:tsx|jsx|typescript|ts|javascript|js)?\s*\n([\s\S]*?)(?:```|$)/gi)].map(m => m[1]).sort((a, b) => b.length - a.length)[0]
  let src = (fenced ?? raw).trim()
  if (!fenced) {
    const at = src.search(/export\s+default|function\s+[A-Z]|const\s+[A-Z]\w*\s*=|<[a-zA-Z]/)
    if (at < 0) return null
    src = src.slice(at)
  }
  // Library imports are optional and anything else is refused, so every import goes.
  src = src.replace(/^\s*import\s[\s\S]*?from\s*['"][^'"\n]+['"];?[ \t]*$/gm, '').replace(/^\s*import\s+['"][^'"\n]+['"];?[ \t]*$/gm, '').trim()
  if (!src) return null
  // A bare JSX tree (small models skip the wrapper) becomes the component.
  if (src.startsWith('<')) src = `export default function Section() {\n  return (\n${src}\n  )\n}`
  return src.length > 30_000 ? null : src
}

const issueText = (i: { message: string; line?: number }) => (i.line ? `line ${i.line}: ${i.message}` : i.message)

/** Classes the section's CSS has no rule for: they would do nothing on the page. */
function deadNote(c: CompiledSection): string[] {
  const dead = deadClasses(c.classes, c.css)
  return dead.length
    ? [`These classes do nothing (no such Tailwind class in this theme): ${dead.slice(0, 12).join(' ')}. Use Tailwind's own classes and the theme colours; an opacity like /60 works on the primary, secondary and accent scales only.`]
    : []
}

type Written = { ok: true; source: string; compiled: CompiledSection } | { ok: false; reason: string }

interface WriteOpts {
  maxTokens?: number
  /** The page's first section. */
  first?: boolean
  repairs?: number
  /** The first write's temperature; repairs run at 0.3. */
  temperature?: number
}

/** One section: write, compile, repair. Compile failures come back as { ok: false }; AI errors, budget and abort throw. */
async function writeSection(ctx: StudioCtx, messages: AiChatMessage[], page: PageKey, onRepair: (issues: string[]) => void, o: WriteOpts = {}): Promise<Written> {
  const repairs = o.repairs ?? REPAIRS
  let issues: string[] = []
  // A section that compiled but still hard-codes store data is kept if the repairs do not get it clean.
  let compiledOnce: Written | null = null
  for (let round = 0; round <= repairs; round++) {
    if (ctx.signal?.aborted) throw new Error('Stopped')
    if (round > 0) onRepair(issues)
    let raw: string
    try {
      raw = await chat(messages, { maxTokens: o.maxTokens ?? MAX_TOKENS, temperature: round === 0 ? (o.temperature ?? 0.85) : 0.3, signal: ctx.signal })
    } catch (err) {
      // Out of budget mid-repair: a section that compiled is kept as it is.
      if (err instanceof StudioBudgetError && compiledOnce) return compiledOnce
      throw err
    }
    const source = extractTsx(raw)
    if (!source) issues = ['Reply with the component in one ```tsx code block: export default function Section() { return (...) }']
    else {
      const r = await compileSection(source, { page })
      if (r.ok) {
        const notes = (page === CARD_PAGE ? [...studioLint(r.section.ast, page), ...cardLint(r.section.ast)] : studioLint(r.section.ast, page, { first: !!o.first, facts: ctx.brief.facts }))
          .concat(templateLint(r.section.ast, page))
          .concat(deadNote(r.section))
        if (!notes.length) return { ok: true, source, compiled: r.section }
        compiledOnce = { ok: true, source, compiled: r.section }
        if (round === repairs) return compiledOnce
        issues = notes
      } else issues = r.issues.map(issueText)
    }
    messages.push({ role: 'assistant', content: raw.slice(0, 30_000) }, { role: 'user', content: repairText(issues) })
  }
  return compiledOnce ?? { ok: false, reason: issues.slice(0, 3).join('; ') || 'could not compile' }
}

// A plain section holding parts the page needs when no written section kept them.
function fallbackSource(parts: string[]): string {
  return `export default function Section() {
  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-8 md:py-12">
      <div className="flex flex-col gap-6">
${parts.map(p => `        <${p} />`).join('\n')}
      </div>
    </section>
  )
}`
}

// A Showcase's sections in the order they are written: what the page cannot do without first (header, opening,
// contact, footer), then those the business has content for, and last those that stay hidden until it adds work,
// reviews or numbers, so a budget that runs out leaves out what would not show yet. Other pages go in plan order.
const LATER: Record<string, number> = { Services: 1, Faqs: 1, Work: 2, Testimonials: 2, Stats: 2 }
export function writeOrder(p: Pick<PlannedPage, 'page' | 'sections'>): number[] {
  const all = p.sections.map((_, i) => i)
  if (p.page !== 'showcase') return all
  const last = p.sections.length - 1
  const rank = (i: number) => {
    const parts = p.sections[i].parts ?? []
    if (i === 0 || i === 1 || i === last || parts.includes('LeadForm')) return 0
    return Math.max(0, ...parts.map(x => LATER[x] ?? 0)) + 1
  }
  return all.sort((a, b) => rank(a) - rank(b) || a - b)
}

async function runLimited<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) await fn(items[i], i)
  }))
}

/**
 * runLimited with the first item sent alone until it is back, at most holdMs: Claude can read a prompt-cache entry only
 * once the answer that wrote it has begun, so calls sent together each write the shared system text and none reads it.
 */
async function runHeld<T>(items: T[], limit: number, holdMs: number, fn: (item: T, i: number) => Promise<void>) {
  if (holdMs <= 0 || items.length < 2 || limit < 2) return runLimited(items, limit, fn)
  const first = fn(items[0], 0)
  let timer: ReturnType<typeof setTimeout> | undefined
  const held = new Promise<void>(resolve => {
    timer = setTimeout(resolve, holdMs)
  })
  try {
    await Promise.race([first, held])
  } finally {
    clearTimeout(timer)
  }
  await Promise.all([first, runLimited(items.slice(1), limit - 1, (item, i) => fn(item, i + 1))])
}

type Skipped = { label: string; reason: string }
const BUDGET_REASON = 'The free generation budget is spent'

/** One section's agent: a write with its repairs, then one fresh try while the page can pay for it. */
async function sectionAgent(ctx: StudioCtx, p: PlannedPage, s: PlannedSection, index: number, onRepair: (issues: string[]) => void): Promise<Written> {
  const thread = (note = ''): AiChatMessage[] => [
    { role: 'system', content: sectionSystem(p.page, ctx.direction, ctx.brief) + templateRules(p.page) },
    { role: 'user', content: sectionUser(ctx.brief, ctx.direction, p, s, index) + note },
  ]
  const first = index === 0
  const r = await writeSection(ctx, thread(), p.page, onRepair, { first })
  if (r.ok || studioBudgetLeft() < RETRY_MIN_INR) return r
  const note = `\n\nAn earlier try at this section was rejected for: ${r.reason.slice(0, 500)}. Write it again from scratch, simpler, and avoid those problems.`
  return writeSection(ctx, thread(note), p.page, onRepair, { first, repairs: 1, temperature: 0.5 })
}

/** A ready-made section's words in the page's own language; in English when the AI can't. */
async function inPageLanguage(ctx: StudioCtx, p: PlannedPage, b: Block | null): Promise<Block | null> {
  if (!b || !ctx.brief.language) return b
  return tweakSection(ctx, b, `Write ${wordsIn(ctx.brief)}. Change nothing but the words.`, p).catch(() => b)
}

/** What the library has handed a page so far. */
interface LibraryState {
  usedParts: Set<string>
  usedSources: Set<string>
  /** Ids of the page's library blocks. */
  fromLibrary: Set<string>
}

export interface PageOpts {
  /** Sections already made (by their index in the plan): kept as they are, not written again. */
  written?: ReadonlyMap<number, Block>
  /** The first section the AI writes goes alone for up to this long (runHeld); 0 sends them together. */
  holdFirstMs?: number
}

/** The page's doc, and how many of its sections the AI wrote and the library gave. */
async function generatePageDetailed(ctx: StudioCtx, page: PlannedPage | string, onEvent: (e: StudioEvent) => void, opts: PageOpts = {}): Promise<{ doc: PageDoc; written: number; library: number }> {
  const p = plannedPage(ctx.plan, page)
  if (!p) throw new Error(`No page ${String(page)} in the plan`)
  // Out of budget before the page starts: stop the build here (a page that runs out midway keeps what it has).
  if (studioBudgetLeft() <= 0) throw new StudioBudgetError()
  const total = p.sections.length
  onEvent({ type: 'page', page: p.key, label: p.label, sections: total })
  const lib = libraryAllowed(ctx, p)
  const showcase = p.page === 'showcase' && !templateMode()
  const slots: (Block | null)[] = new Array(total).fill(null)
  const skipped: Skipped[] = []
  const missed: { index: number; reason: string; issue: string }[] = []
  const section = (index: number, status: 'writing' | 'repairing' | 'done' | 'skipped', extra: { issues?: string[]; source?: 'ai' | 'library' } = {}) =>
    onEvent({ type: 'section', page: p.key, index, total, label: p.sections[index].label, status, ...extra })
  const skip = (index: number, reason: string, issue: string) => {
    console.warn(`[studio] ${p.key}: "${p.sections[index].label}" left out:`, reason.slice(0, 200))
    skipped.push({ label: p.sections[index].label, reason })
    section(index, 'skipped', { issues: [issue] })
  }
  // A section the AI did not write: filled from the ready-made ones once the AI is done.
  const miss = (index: number, reason: string, issue: string) => {
    if (lib || showcase) missed.push({ index, reason, issue })
    else skip(index, reason, issue)
  }
  let budgetOut = false
  for (const [index, made] of opts.written ?? []) {
    if (index < 0 || index >= total) continue
    slots[index] = made
    section(index, 'done', { source: 'ai' })
  }
  try {
    await runHeld(writeOrder(p).filter(i => !slots[i]), lanesFor(p), opts.holdFirstMs ?? 0, async (index: number) => {
      const s: PlannedSection = p.sections[index]
      if (budgetOut) {
        miss(index, BUDGET_REASON, 'budget')
        return
      }
      section(index, 'writing')
      let r: Written
      try {
        r = await sectionAgent(ctx, p, s, index, issues => section(index, 'repairing', { issues }))
      } catch (err) {
        if (err instanceof StudioBudgetError) budgetOut = true
        else if (err instanceof StudioAiDownError || ctx.signal?.aborted) throw err
        r = { ok: false, reason: (err as Error).message?.slice(0, 200) ?? 'AI error' }
      }
      if (r.ok) {
        slots[index] = codeBlock(s.label, r.source, r.compiled)
        section(index, 'done', { source: 'ai' })
      } else miss(index, r.reason, r.reason)
    })
  } catch (err) {
    onEvent({ type: 'error', page: p.key, message: (err as Error).message?.slice(0, 200) ?? 'Stopped' })
    throw err
  }

  const state: LibraryState = { usedParts: new Set(), usedSources: new Set(), fromLibrary: new Set() }
  for (const b of slots) {
    if (!b) continue
    compiledOf(b)?.components.forEach(x => state.usedParts.add(x))
    state.usedSources.add(String(b.props.source))
  }
  // A Showcase the AI wrote nothing of is a failed design, not a ready-made one: the owner's page stays, still free.
  if (showcase && missed.length === total) throw new Error(`No section could be written: ${missed[0].reason}`)
  // Each missed section in its planned place, with a ready-made section for its planned parts.
  for (const { index, reason, issue } of missed.sort((a, b) => a.index - b.index)) {
    const b = showcase
      ? await inPageLanguage(ctx, p, await showcaseSection(ctx, p, index, state.usedParts))
      : (await librarySections(ctx, p, { count: 1, want: p.sections[index].parts, usedParts: state.usedParts, usedSources: state.usedSources }))[0]
    if (b) {
      console.warn(`[studio] ${p.key}: "${p.sections[index].label}" ready-made:`, reason.slice(0, 200))
      if (showcase) compiledOf(b)?.components.forEach(x => state.usedParts.add(x))
      slots[index] = b
      state.fromLibrary.add(b.id)
      section(index, 'done', { source: 'library' })
    } else skip(index, reason, issue)
  }

  const kept = slots.filter((b): b is Block => !!b)
  if (!kept.length && total) onEvent({ type: 'error', page: p.key, message: `No section could be written: ${skipped[0]?.reason ?? 'unknown'}` })
  const doc = await withRequiredParts(ctx, kept, p, skipped, lib ? state : null)
  onEvent({ type: 'done', page: p.key, doc, skipped })
  const inDoc = new Set(doc.order)
  return {
    doc,
    written: kept.filter(b => inDoc.has(b.id) && !state.fromLibrary.has(b.id)).length,
    library: [...state.fromLibrary].filter(id => inDoc.has(id)).length,
  }
}

/** The page's sections written as code sections, in plan order, ready for `web` and `web_mobile` alike. */
export async function generatePage(ctx: StudioCtx, page: PlannedPage | string, onEvent: (e: StudioEvent) => void = () => {}, opts: PageOpts = {}): Promise<PageDoc> {
  return (await generatePageDetailed(ctx, page, onEvent, opts)).doc
}

/**
 * Some sections of a planned page (by index), each written as generatePage writes it with the whole plan in view; null
 * for one the AI did not write. Nothing is added: no ready-made section, no required part.
 */
export async function writeSections(ctx: StudioCtx, p: PlannedPage, indices: number[], holdFirstMs = 0): Promise<(Block | null)[]> {
  if (studioBudgetLeft() <= 0) throw new StudioBudgetError()
  const out: (Block | null)[] = indices.map(() => null)
  await runHeld(indices, lanesFor(p), holdFirstMs, async (index, i) => {
    const s = p.sections[index]
    if (!s) return
    let r: Written
    try {
      r = await sectionAgent(ctx, p, s, index, () => {})
    } catch (err) {
      if (err instanceof StudioBudgetError || err instanceof StudioAiDownError || ctx.signal?.aborted) throw err
      r = { ok: false, reason: (err as Error).message?.slice(0, 200) ?? 'AI error' }
    }
    if (r.ok) out[i] = codeBlock(s.label, r.source, r.compiled)
    else console.warn(`[studio] ${p.key}: "${s.label}" not written:`, r.reason.slice(0, 200))
  })
  return out
}

/**
 * A store or business page made only of library sections, with no AI call (the build's budget is spent): one per
 * planned section, then the parts the page needs and its fewest sections.
 */
export async function libraryPage(ctx: StudioCtx, page: PlannedPage | string, onEvent: (e: StudioEvent) => void = () => {}): Promise<PageDoc> {
  const p = plannedPage(ctx.plan, page)
  if (!p) throw new Error(`No page ${String(page)} in the plan`)
  if (!libraryAllowed(ctx, p)) throw new Error(`${p.label} has no ready-made sections`)
  const total = p.sections.length
  onEvent({ type: 'page', page: p.key, label: p.label, sections: total })
  const state: LibraryState = { usedParts: new Set(), usedSources: new Set(), fromLibrary: new Set() }
  const kept: Block[] = []
  const skipped: Skipped[] = []
  for (const [index, s] of p.sections.entries()) {
    const [b] = await librarySections(ctx, p, { count: 1, want: s.parts, usedParts: state.usedParts, usedSources: state.usedSources })
    if (b) {
      kept.push(b)
      state.fromLibrary.add(b.id)
      onEvent({ type: 'section', page: p.key, index, total, label: s.label, status: 'done', source: 'library' })
    } else {
      skipped.push({ label: s.label, reason: 'No ready-made section fits' })
      onEvent({ type: 'section', page: p.key, index, total, label: s.label, status: 'skipped', issues: ['library'] })
    }
  }
  const doc = await withRequiredParts(ctx, kept, p, skipped, state)
  onEvent({ type: 'done', page: p.key, doc, skipped })
  return doc
}

const compiledOf = (b: Block) => b.props.compiled as CompiledSection | undefined

/**
 * The doc for the kept blocks, held to the page rules: a once-only part (the payment step) stays in the first section
 * that has it, and parts the page must have that no section kept go into a library section that holds them, else a
 * plain fallback section. With the library, the page is then filled up to its fewest sections, at the end.
 */
async function withRequiredParts(ctx: StudioCtx, kept: Block[], p: PlannedPage, skipped: Skipped[], lib: LibraryState | null): Promise<PageDoc> {
  const list: Block[] = []
  const seen = new Set<string>()
  for (const b of kept) {
    const ast = compiledOf(b)?.ast
    const once = [...ONCE_COMPONENTS].filter(n => countComponent(ast, n) > 0)
    if (once.some(n => seen.has(n))) {
      skipped.push({ label: String(b.props.label), reason: `repeats <${once.join(', ')} />, which the page has once` })
      continue
    }
    once.forEach(n => seen.add(n))
    list.push(b)
  }
  const used = () => new Set(list.flatMap(b => compiledOf(b)?.components ?? []))
  let missing = p.required.filter(x => !used().has(x))
  while (lib && missing.length) {
    const [b] = await librarySections(ctx, p, { count: 1, want: missing, strict: true, usedParts: lib.usedParts, usedSources: lib.usedSources })
    if (!b) break
    list.push(b)
    lib.fromLibrary.add(b.id)
    const now = used()
    missing = missing.filter(x => !now.has(x))
  }
  if (missing.length) {
    const source = fallbackSource(missing)
    const r = await compileSection(source, { page: p.page })
    if (r.ok) {
      list.push(codeBlock(missing.join(', '), source, r.section))
      r.section.components.forEach(x => lib?.usedParts.add(x))
    } else skipped.push({ label: 'Required parts', reason: r.issues.map(issueText).join('; ').slice(0, 300) })
  }
  const min = p.minSections ?? 0
  if (lib && list.length < min) {
    for (const b of await librarySections(ctx, p, { count: min - list.length, usedParts: lib.usedParts, usedSources: lib.usedSources })) {
      list.push(b)
      lib.fromLibrary.add(b.id)
    }
  }
  const doc = normalizeDoc({ blocks: Object.fromEntries(list.map(b => [b.id, b])), order: list.map(b => b.id) })
  for (const i of checkPageParts(doc, p.page, null)) skipped.push({ label: 'Page', reason: i.message })
  const v = validateDoc(doc, siteRegistry, { audience: p.audience, surface: 'web', page: p.page })
  for (const i of v.issues) skipped.push({ label: String(list.find(b => b.id === i.blockId)?.props.label ?? 'Section'), reason: i.message })
  return v.doc
}

/**
 * A page planned again and written again: a different set of sections, not a reshuffle. Returns both. Throws when the
 * AI wrote none of it (library sections alone), so the owner's current version is kept.
 */
export async function regeneratePage(ctx: StudioCtx, page: PlannedPage | string, onEvent: (e: StudioEvent) => void = () => {}): Promise<{ page: PlannedPage; doc: PageDoc }> {
  const current = plannedPage(ctx.plan, page)
  if (!current) throw new Error(`No page ${String(page)} in the plan`)
  const fresh = current.page === 'showcase' ? await replanShowcase(ctx.brief, ctx.plan, current) : ((await replanPage(ctx.brief, ctx.plan, current.key)) ?? current)
  const plan = { ...ctx.plan, pages: ctx.plan.pages.map(x => (x.key === fresh.key ? fresh : x)) }
  const r = await generatePageDetailed({ ...ctx, plan }, fresh, onEvent)
  if (!r.written) throw new Error(`No section of ${fresh.label} could be written`)
  return { page: fresh, doc: r.doc }
}

/**
 * The site's product card (lib/site/card.ts), written for the direction and the owner's style: a `card` page holding
 * one code section, saved under CARD_KEY. Two tries, then the library's card in the nearest style (not with
 * `library: false`, so a rebuild keeps the current card); throws when that fails too, and the store's ProductCard stands in.
 */
export async function generateCard(ctx: StudioCtx, opts: { library?: boolean } = {}): Promise<PageDoc> {
  if (studioBudgetLeft() <= 0) throw new StudioBudgetError()
  let failure: unknown = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const note = attempt && failure instanceof Error ? `\n\nAn earlier try at this card was rejected for: ${failure.message.slice(0, 400)}. Write it again from scratch, simpler.` : ''
    const messages: AiChatMessage[] = [
      { role: 'system', content: cardSystem(ctx.direction, ctx.brief) + templateRules(CARD_PAGE) },
      { role: 'user', content: cardUser(ctx.brief, ctx.direction) + note },
    ]
    try {
      const r = await writeSection(ctx, messages, CARD_PAGE, () => {}, { maxTokens: CARD_TOKENS, ...(attempt ? { temperature: 0.5 } : {}) })
      if (!r.ok) {
        failure = new Error(`The product card could not be written: ${r.reason}`)
        continue
      }
      const block = codeBlock('Product card', r.source, r.compiled)
      const v = validateDoc(normalizeDoc({ blocks: { [block.id]: block }, order: [block.id] }), siteRegistry, { audience: 'store', surface: 'web', page: CARD_PAGE })
      if (v.doc.order.length) return v.doc
      failure = new Error(`The product card was refused: ${v.issues[0]?.message ?? 'invalid'}`)
    } catch (err) {
      if (err instanceof StudioAiDownError || ctx.signal?.aborted) throw err
      failure = err
      if (err instanceof StudioBudgetError) break
    }
  }
  const lib = opts.library === false ? null : await libraryCard(ctx)
  if (lib) return lib
  throw failure instanceof Error ? failure : new Error('The product card could not be written')
}

/** The page a code section belongs on: the given one, else the first planned page that allows all its parts. */
function pageForBlock(ctx: StudioCtx, block: Block, page?: PlannedPage | string): PageKey {
  if (page === CARD_KEY || page === CARD_PAGE) return CARD_PAGE
  const given = page ? plannedPage(ctx.plan, page) : null
  if (given) return given.page
  const used = compiledOf(block)?.components ?? []
  return ctx.plan.pages.find(x => used.every(c => partsFor(x.page).includes(c)))?.page ?? 'home'
}

/**
 * One code section changed as the owner asks (same block id). `page` (a plan key or page) tells the compiler which
 * parts are allowed; without it the first planned page that allows the section's parts is used.
 */
export async function tweakSection(ctx: StudioCtx, block: Block, instruction: string, page?: PlannedPage | string): Promise<Block> {
  const label = String(block.props.label ?? 'Section')
  const source = String(block.props.source ?? '')
  if (!source) throw new Error('That block has no code to change')
  const key = pageForBlock(ctx, block, page)
  const messages: AiChatMessage[] = [
    { role: 'system', content: sectionSystem(key, ctx.direction, ctx.brief) },
    { role: 'user', content: tweakUser(ctx.brief, ctx.direction, label, source, instruction.trim().slice(0, 1000)) },
  ]
  const r = await writeSection(ctx, messages, key, () => {})
  if (!r.ok) throw new Error(`The AI could not make that change: ${r.reason}`)
  return codeBlock(label, r.source, r.compiled, block.id)
}
