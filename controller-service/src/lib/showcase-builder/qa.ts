import { normalizeTheme, topBlocks, type Block, type CodeNode, type PageDoc } from '@jeffi/site-blocks'
import { applyOps, type DesignOp } from '@jeffi/site-blocks/design'
import { critiquePage, fixPage, type Finding } from '@/lib/site/critique'
import { compileCodeProps, upgradeCodeProps } from '@/lib/site/code/compile'
import { critiqueTrees } from '@/lib/site/code/tree-critique'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { saveStudioPage, updateStudioSession, type StudioSession } from '@controller/lib/site-studio/sessions'

// The checks a careful designer does before sending a page, with no AI and no browser: the site editor's critique (empty
// blocks, a banner's heading on a busy picture, the accent too pale for white text) and the trees' own (words too pale for
// their background, a skipped heading level, a picture with no description). Safe fixes are applied to the studio's page
// and saved; what is left is returned for the log. Text that is too long is only reported (shortening it asks the AI).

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

/**
 * Checks the built Showcase page and fixes what is safe, saving it on the studio session (page and theme). Never throws
 * and never calls the AI: the long-text findings are held back from the fixer, which would shorten them with a model.
 */
export async function qaShowcasePage(session: StudioSession): Promise<{ session: StudioSession; report: QaReport } | null> {
  const original = session.pages?.[SHOWCASE_PAGE_KEY]
  if (!original) return null
  try {
    const theme0 = normalizeTheme(session.theme ?? (session.direction as { theme?: object } | null)?.theme ?? null)
    const found: Finding[] = await critiquePage(original, REF, theme0)
    const left: string[] = found.filter(f => !f.fixable || f.code === 'too_long').map(f => f.message)
    const fixable = found.filter(f => f.fixable && f.code !== 'too_long')
    const r = await fixPage(original, fixable, theme0)
    const t = await fixTrees(r.doc, r.theme ?? theme0)
    const report: QaReport = { found: found.length + t.found, fixed: r.fixed + t.fixed, left: [...left, ...t.left].slice(0, 12) }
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
