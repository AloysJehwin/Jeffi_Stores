import 'server-only'
import { updateBlock, type PageDoc } from '@jeffi/site-blocks'
import { compileSection } from '@/lib/site/code/compile'
import { codeLiterals, editCodeLiterals, LiteralEditError } from '@/lib/site/code/literals'
import { rewordPage, StudioAiDownError, StudioBudgetError, wordy, type WordSection, type WordSlot } from '@/lib/site/studio'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { claimFreeShowcaseGeneration, getShowcaseById, recordShowcaseGeneration, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { studioCtx } from '@controller/lib/site-studio/build'
import { freeBudgetLeft, funded } from '@controller/lib/site-studio/funded'
import { finishBuild, saveStudioPage, type StudioSession } from '@controller/lib/site-studio/sessions'
import { applyContentWords, CONTENT_SECTION, contentSection } from './content-words'
import { copyStudioPage } from './publish'
import { addStarterContent } from './starter'

// An outreach Showcase designed inside the page it wears: the sketch's sections, look, order and pictures are the site
// its owner saw through the link, so the design writes only their words (lib/site/studio/reword.ts), section by
// section through the same edit the console's word editor makes (codeLiterals → editCodeLiterals → compile). A section
// whose new words do not compile keeps its old ones; starter services and questions fill lists still empty. The site's
// own texts written in another script than its language's go along (content-words.ts): one language on the page.

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

// A value written right beside a JSX text ({b.name} after "Hello from "); string literals have none.
function beside(source: string, at: number): Pick<WordSlot, 'before' | 'after'> {
  if (/["'`]/.test(source[at] ?? '')) return {}
  const ends = [source.indexOf('<', at), source.indexOf('{', at)].filter(i => i >= 0)
  const end = ends.length ? Math.min(...ends) : -1
  const expr = (open: number) => {
    const close = source.indexOf('}', open)
    const e = close > open ? source.slice(open + 1, close).trim() : ''
    return e && e.length <= 40 && !/[{<]/.test(e) ? e : 'a value'
  }
  const after = end >= 0 && source[end] === '{' ? expr(end) : undefined
  const open = source[at - 1] === '}' ? source.lastIndexOf('{', at - 1) : -1
  const before = open >= 0 ? expr(open) : undefined
  return { ...(before ? { before } : {}), ...(after ? { after } : {}) }
}

/** The words of a page's shown code sections, as the words pass reads them. */
export function wordSections(doc: PageDoc): WordSection[] {
  const out: WordSection[] = []
  for (const id of doc.order) {
    const b = doc.blocks[id]
    if (b?.type !== 'code_section' || b.visibility?.hidden) continue
    const source = String(b.props.source ?? '')
    const words = codeLiterals(source)
      .filter(l => (l.kind === 'text' || l.kind === 'alt') && wordy(l.value))
      .map(l => ({ id: l.id, label: l.label, value: l.value, ...(l.kind === 'text' ? beside(source, Number(l.id)) : {}) }))
    if (words.length) out.push({ id, label: String(b.props.label ?? 'Section'), words })
  }
  return out
}

/** The page with new words written into its sections; how many changed. A section whose edit fails stays as it was. */
export async function rewordDoc(doc: PageDoc, words: Record<string, Record<string, string>>): Promise<{ doc: PageDoc; changed: number }> {
  let next = doc
  let changed = 0
  for (const id of doc.order) {
    const block = next.blocks[id]
    const want = words[id]
    if (!want || block?.type !== 'code_section') continue
    const before = String(block.props.source ?? '')
    const now = new Map(codeLiterals(before).map(l => [l.id, l.value]))
    const edits = Object.entries(want).flatMap(([lid, to]) => (now.has(lid) ? [{ id: lid, from: now.get(lid)!, to }] : []))
    if (!edits.length) continue
    let source: string
    try {
      source = editCodeLiterals(before, edits)
    } catch (err) {
      if (err instanceof LiteralEditError) continue
      throw err
    }
    const r = await compileSection(source, { page: 'showcase' })
    if (!r.ok) {
      console.warn(`[showcase] words of "${String(block.props.label ?? id)}" kept: ${r.issues[0]?.message ?? 'did not compile'}`)
      continue
    }
    next = updateBlock(next, id, { props: { ...block.props, source, compiled: r.section } })
    changed++
  }
  return { doc: next, changed }
}

export interface WordsOpts {
  notes?: string
}

/** The words pass on the session's page (inside the caller's budget): saved on the studio, then onto a draft site. */
export async function rewordShowcase(session: StudioSession, site: ShowcaseSiteRow | null, o: WordsOpts = {}): Promise<{ changed: number; sections: number } | null> {
  const doc = session.pages?.[SHOWCASE_PAGE_KEY]
  if (!doc?.order.length) return null
  const brief = studioCtx(session).brief
  const details = site ? contentSection(site, brief.language) : null
  const sections = [...wordSections(doc), ...(details ? [details] : [])]
  if (!sections.length) return { changed: 0, sections: 0 }
  const words = await rewordPage(brief, sections, { notes: o.notes })
  const r = await rewordDoc(doc, words)
  const own = details && site ? await applyContentWords(site.id, details.words, words[CONTENT_SECTION] ?? {}) : 0
  if (r.changed) {
    await saveStudioPage(session.id, SHOWCASE_PAGE_KEY, r.doc)
    if (site?.status === 'draft') await copyStudioPage(site, { ...session, pages: { ...session.pages, [SHOWCASE_PAGE_KEY]: r.doc } }).catch(err => console.warn('[showcase] worded page not copied:', errText(err)))
  }
  return { changed: r.changed + own, sections: sections.length }
}

/** Words and starter lists together, on one budget; the starter content never fails the run. */
export async function wordsAndStarter(session: StudioSession, site: ShowcaseSiteRow, budgetInr: number, o: WordsOpts = {}) {
  const [words] = await funded(session.id, budgetInr, () =>
    Promise.all([rewordShowcase(session, site, o), addStarterContent(site, studioCtx(session).brief, { keepPictures: true }).catch(() => null)])
  )
  return words
}

/**
 * The free generation of an outreach Showcase (claimed by claimBuild): its words written for the business on the page
 * it wears. Counted and finished like runShowcaseBuild's; a run that wrote no words fails and leaves the sketch as it was.
 */
export async function runWordsBuild(session: StudioSession, site: ShowcaseSiteRow, o: WordsOpts = {}): Promise<StudioSession | null> {
  const id = session.id
  await claimFreeShowcaseGeneration(site.id).catch(() => false)
  try {
    const words = await wordsAndStarter(session, site, freeBudgetLeft(session), o)
    if (!words) return finishBuild(id, false, 'Your page is not there yet.')
    if (words.sections && !words.changed) throw new Error('no words were written')
    await recordShowcaseGeneration(site.id, { free: true }).catch(err => console.warn('[showcase] generation not counted:', errText(err)))
    return finishBuild(id, true)
  } catch (err) {
    console.error('[showcase] words pass failed:', errText(err))
    const message =
      err instanceof StudioAiDownError
        ? `${err.message} Try again in a little while.`
        : err instanceof StudioBudgetError
          ? 'The free generation budget ran out before your page was finished.'
          : 'The AI stopped before your page was finished. Try again: it is still free.'
    return finishBuild(id, false, message)
  }
}

/** The page's words again (claimed by claimRebuild) on the newer brief: what changes is words, never the look. */
export async function runWordsRebuild(claimed: StudioSession, budgetInr: number, o: WordsOpts = {}): Promise<{ changed: number } | null> {
  const site = claimed.site_id ? await getShowcaseById(claimed.site_id) : null
  if (!site) return null
  const words = await wordsAndStarter(claimed, site, budgetInr, o)
  return words ? { changed: words.changed } : null
}
