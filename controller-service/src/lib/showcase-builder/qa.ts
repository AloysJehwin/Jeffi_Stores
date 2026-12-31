import { normalizeTheme, topBlocks, type Block, type CodeNode, type PageDoc } from '@jeffi/site-blocks'
import { applyOps, type DesignOp } from '@jeffi/site-blocks/design'
import { critiquePage, fixPage, type Finding } from '@/lib/site/critique'
import { compileCodeProps, upgradeCodeProps } from '@/lib/site/code/compile'
import { critiqueTrees } from '@/lib/site/code/tree-critique'
import { wrongScript } from '@/lib/site/studio/script-check'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { statKey } from '@/lib/showcase/views'
import { controlPlanePool } from '@/lib/tenant-registry'
import { saveStudioPage, updateStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'
import { contentSection } from './content-words'
import { wordSections } from './words'

// The checks a careful designer does before sending a page, with no AI and no browser: the site editor's critique (empty
// blocks, a banner's heading on a busy picture, the accent too pale for white text) and the trees' own (words too pale for
// their background, a skipped heading level, a picture with no description). Safe fixes are applied to the studio's page
// and saved; what is left is returned for the log. Text that is too long is only reported (shortening it asks the AI),
// and so are words not in the site's language. A number the site holds twice is
// kept once. Picture places without a picture and rows with fewer items than columns need nothing here: the parts
// draw the trade's sign and fit the columns (tiles.tsx).

type QaSite = Pick<ShowcaseSiteRow, 'business' | 'content'> & { id?: string }

const REF = { audience: 'store', surface: 'web', page: 'showcase' } as const

export interface QaReport {
  found: number
  fixed: number
  /** What it could not fix, one line each. */
  left: string[]
}

const sectionsOf = (doc: PageDoc) =>
  topBlocks(doc)
    .filter(b => b.type === 'code_section' && !b.visibility?.hidden)
    .map(b => ({ block: b.id, label: String(b.props.label ?? 'a section'), props: b.props as Record<string, unknown> }))

/** The tree fixes that are plain design operations, applied section by section; a section that no longer compiles keeps its own. */
async function fixTrees(doc: PageDoc, theme: ReturnType<typeof normalizeTheme>): Promise<{ doc: PageDoc; found: number; fixed: number; left: string[] }> {
  const sections = sectionsOf(doc)
    .map(s => ({ ...s, tree: upgradeCodeProps(s.props, 'showcase').tree as CodeNode | undefined }))
    .filter((s): s is typeof s & { tree: CodeNode } => !!s.tree)
  const findings = critiqueTrees(sections.map(s => ({ block: s.block, label: s.label, tree: s.tree })), theme)
  const left: string[] = []
  let fixed = 0
  const next: PageDoc = { ...doc, blocks: { ...doc.blocks } }
  for (const s of sections) {
    const ops: DesignOp[] = findings.filter(f => f.block === s.block && f.fix && 'ops' in f.fix).flatMap(f => (f.fix as { ops: DesignOp[] }).ops)
    const count = findings.filter(f => f.block === s.block && f.fix && 'ops' in f.fix).length
    if (!ops.length) continue
    try {
      const tree = applyOps(s.tree, ops).tree
      const props = upgradeCodeProps(s.props, 'showcase')
      const r = await compileCodeProps({ ...props, tree, source: '' }, 'showcase')
      if (!r.ok) {
        left.push(`${s.label}: ${count} fix(es) did not compile`)
        continue
      }
      next.blocks[s.block] = { ...(doc.blocks[s.block] as Block), props: r.props }
      fixed += count
    } catch (err) {
      left.push(`${s.label}: ${((err as Error)?.message || 'fix failed').slice(0, 120)}`)
    }
  }
  for (const f of findings) if (!(f.fix && 'ops' in f.fix)) left.push(f.message)
  return { doc: fixed ? next : doc, found: findings.length, fixed, left }
}

const languageName = (code?: string | null): string => {
  try {
    return code ? (new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code) : 'English'
  } catch {
    return code || 'English'
  }
}

/** The page's words and the site's own texts not in the script of its language (`locale`, English when none). */
export function offLanguage(doc: PageDoc, site: Pick<ShowcaseSiteRow, 'business' | 'content'> | null, locale?: string | null): string[] {
  const page = wordSections(doc).flatMap(s => s.words.map(w => w.value)).filter(v => wrongScript(v, locale))
  return [...page, ...(site ? (contentSection(site, locale)?.words ?? []).map(w => w.value) : [])]
}

function languageLine(doc: PageDoc, site: Pick<ShowcaseSiteRow, 'business' | 'content'> | null, locale?: string | null): string | null {
  const off = offLanguage(doc, site, locale)
  if (!off.length) return null
  return `${off.length} text(s) not in ${languageName(locale)}: ${off.slice(0, 3).map(v => JSON.stringify(v.slice(0, 40))).join(', ')}`
}

/**
 * Checks the built Showcase page and fixes what is safe, saving it on the studio session (page and theme). Never throws
 * and never calls the AI: the long-text findings are held back from the fixer, which would shorten them with a model.
 * With the site, its own texts are read too.
 */
/** The site's numbers with each kept once ("15+" from the listing and from their words); 1 when that changed them. */
async function dropDoubledStats(site: QaSite | null): Promise<number> {
  const have = site?.content?.stats ?? []
  const kept = have.filter((x, i) => !statKey(x?.value) || have.findIndex(o => statKey(o?.value) === statKey(x.value)) === i)
  if (!site?.id || kept.length === have.length) return 0
  const r = await controlPlanePool().query(
    `UPDATE showcase_sites SET content = content || jsonb_build_object('stats', $2::jsonb), updated_at = now() WHERE id = $1 AND content->'stats' = $3::jsonb`,
    [site.id, JSON.stringify(kept), JSON.stringify(have)]
  )
  return r.rowCount ? 1 : 0
}

/** A page without one picture never goes out silently: a line for the log and the build's report. */
export const noPictureLine = (site: QaSite | null) => (site && !(site.content.pictures ?? []).length && !site.content.services.some(x => x.image) ? 'The page has no picture: none was found or made for it' : null)

export async function qaShowcasePage(session: StudioSession, site: QaSite | null = null): Promise<{ session: StudioSession; report: QaReport } | null> {
  const original = session.pages?.[SHOWCASE_PAGE_KEY]
  if (!original) return null
  try {
    const theme0 = normalizeTheme(session.theme ?? (session.direction as { theme?: object } | null)?.theme ?? null)
    const found: Finding[] = await critiquePage(original, REF, theme0)
    const left: string[] = found.filter(f => !f.fixable || f.code === 'too_long').map(f => f.message)
    const fixable = found.filter(f => f.fixable && f.code !== 'too_long')
    const r = await fixPage(original, fixable, theme0)
    const t = await fixTrees(r.doc, r.theme ?? theme0)
    const language = languageLine(t.doc, site, (session.brief as { language?: string } | null)?.language)
    const doubled = await dropDoubledStats(site).catch(() => 0)
    const bare = noPictureLine(site)
    const report: QaReport = { found: found.length + t.found + (language ? 1 : 0) + doubled, fixed: r.fixed + t.fixed + doubled, left: [...(language ? [language] : []), ...left, ...t.left].slice(0, bare ? 11 : 12).concat(bare ? [bare] : []) }
    if (!report.fixed) return { session, report }
    if (t.doc !== original) await saveStudioPage(session.id, SHOWCASE_PAGE_KEY, t.doc)
    let fresh = session
    if (r.theme) {
      const patch = { accent: r.theme.accent, primary: r.theme.primary }
      const direction = session.direction && typeof session.direction === 'object' ? (session.direction as { theme?: object }) : null
      fresh = (await updateStudioSession(session.id, { theme: { ...(session.theme ?? theme0), ...patch }, ...(direction ? { direction: { ...direction, theme: { ...direction.theme, ...patch } } } : {}) })) ?? session
    }
    return { session: { ...fresh, pages: { ...fresh.pages, [SHOWCASE_PAGE_KEY]: t.doc } }, report }
  } catch (err) {
    console.warn('[showcase-qa] checks failed:', ((err as Error)?.message || 'unknown error').slice(0, 300))
    return null
  }
}
