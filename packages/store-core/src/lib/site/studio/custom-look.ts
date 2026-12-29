import { topBlocks, type Block, type CodeValue, type PageDoc, type ThemeTokens } from '@jeffi/site-blocks'
import type { CodeNode } from '../code/ast'
import { upgradeCodeProps } from '../code/compile'
import { critiqueTrees, type TreeFinding } from '../code/tree-critique'
import { tweakSection } from './generate'
import type { PlannedPage, StudioCtx } from './types'

// The custom design's look check (controller lib/showcase-custom/look.ts runs it): what the page's code shows, what a
// browser measured on a phone and a computer, and what the AI saw in pictures of it, as findings per section; then
// the worst sections repaired in the design's own look, every text kept as the word it is.

export type LookSeverity = 'high' | 'medium' | 'low'
export interface LookFinding {
  /** The section's block id. */
  section: string
  problem: string
  severity: LookSeverity
}

export interface SectionMeasure {
  id: string
  top: number
  height: number
  wide: number
  tiny: number
  small: number
  broken: number
  soft: number
}

/** One width as the camera (controller-service/look-camera) sends it back. */
export interface PageShot {
  width: number
  /** The screen's height: each picture is one screen. */
  screen: number
  height: number
  images: string[]
  measures: { overflow: number; sections: SectionMeasure[] }
}

const RANK: Record<LookSeverity, number> = { high: 3, medium: 2, low: 1 }
const MOST_SEEN = 12

/** The page's sections in order: block id and label. */
export function pageSections(doc: PageDoc): { id: string; label: string }[] {
  return topBlocks(doc)
    .filter(b => !b.visibility?.hidden)
    .map(b => ({ id: b.id, label: String(b.props.label ?? b.type).slice(0, 60) }))
}

function codeSeverity(f: TreeFinding): LookSeverity {
  if (f.code === 'off_screen' || f.code === 'slide_overflow') return 'high'
  if (f.code === 'contrast') return f.severity === 'error' ? 'high' : 'medium'
  return f.code === 'no_alt' || f.code === 'heading_order' ? 'low' : 'medium'
}

const classList = (v: CodeValue | undefined): string[] =>
  !v ? [] : v.k === 'lit' ? (typeof v.v === 'string' ? v.v.split(/\s+/) : []) : v.k === 'tpl' ? v.parts.flatMap(p => (typeof p === 'string' ? p.split(/\s+/) : [])) : []

/** Whether a part of the code stays fixed over the page on a phone (one shown only once opened excepted). */
function pinnedOnPhone(n: CodeNode | undefined): boolean {
  if (!n) return false
  if (n.t === 'el' || n.t === 'cmp') {
    const cls = classList(n.props?.className)
    if (cls.some(c => /^(?:max-(?:sm|md):)?fixed$/.test(c)) && !cls.includes('hidden')) return true
  }
  const kids = n.t === 'el' || n.t === 'frag' ? n.children : n.t === 'cmp' ? [...(n.children ?? []), n.render?.body] : n.t === 'cond' ? [n.then, n.else] : n.t === 'each' ? [n.body] : []
  return (kids ?? []).some(pinnedOnPhone)
}
const PINNED = 'On a phone a part of this section stays fixed over the page and keeps covering the content; let it scroll with the page.'

/** What the page's code shows: contrast, lengths, picture descriptions, heading order, things off a phone's screen or
 *  covering its content for good. */
export function codeFindings(doc: PageDoc, theme: ThemeTokens): LookFinding[] {
  const sections = topBlocks(doc)
    .filter(b => b.type === 'code_section' && !b.visibility?.hidden)
    .map(b => ({ block: b.id, label: String(b.props.label ?? 'a section'), tree: upgradeCodeProps(b.props, 'showcase').tree as CodeNode | undefined }))
    .filter((x): x is { block: string; label: string; tree: CodeNode } => !!x.tree)
  const pinned = sections.filter(s => pinnedOnPhone(s.tree)).map(s => ({ section: s.block, problem: PINNED, severity: 'high' as const }))
  return [...critiqueTrees(sections, theme).map(f => ({ section: f.block, problem: f.message, severity: codeSeverity(f) })), ...pinned]
}

/**
 * What the browser measured, as findings. A picture that did not load is not counted when the camera kept the page
 * from a host (it can't tell which pictures were kept back).
 */
export function measuredFindings(shots: PageShot[], heldBack: boolean): LookFinding[] {
  const out: LookFinding[] = []
  for (const shot of shots) {
    const phone = shot.width < 600
    const on = phone ? 'on a phone' : 'on a computer'
    for (const m of shot.measures.sections) {
      if (!m.id) continue
      if (m.wide) out.push({ section: m.id, severity: 'high', problem: `${m.wide} element(s) run past the right edge of the screen ${on}.` })
      if (m.broken && !heldBack) out.push({ section: m.id, severity: 'high', problem: `${m.broken} picture(s) do not load ${on}.` })
      if (phone && m.tiny) out.push({ section: m.id, severity: 'medium', problem: `${m.tiny} text(s) are smaller than 12 px on a phone.` })
      if (phone && m.small) out.push({ section: m.id, severity: 'medium', problem: `${m.small} link(s) or button(s) are smaller than 32 px on a phone.` })
      if (m.soft) out.push({ section: m.id, severity: 'low', problem: `${m.soft} picture(s) are drawn much larger than they are ${on}, so they look soft.` })
    }
  }
  return out
}

/** Which pictures show a section (1-based, phone pictures first, as the camera sent them). */
function picturesOf(shots: PageShot[], id: string): string {
  let first = 1
  const parts: string[] = []
  for (const shot of shots) {
    const m = shot.measures.sections.find(s => s.id === id)
    const n = shot.images.length
    if (m && n) {
      const at = (y: number) => Math.min(n - 1, Math.floor(y / shot.screen))
      const a = first + at(m.top)
      const b = first + at(m.top + Math.max(m.height - 1, 0))
      parts.push(`${shot.width < 600 ? 'phone' : 'computer'} ${a === b ? a : `${a}-${b}`}`)
    }
    first += n
  }
  return parts.join(', ') || 'not in the pictures'
}

/** What the AI is asked about the pictures: findings on the page's sections, as JSON. */
export function lookPrompt(sections: { id: string; label: string }[], shots: PageShot[], o: { fontsShown: boolean; measured: LookFinding[] }): string {
  let n = 0
  const ranges = shots.map(s => {
    const from = n + 1
    n += s.images.length
    return `pictures ${from}-${n}: a ${s.width < 600 ? 'phone' : 'computer'} ${s.width} px wide, one screen each from the top`
  })
  const list = sections.map(s => `- ${s.id} "${s.label}" (${picturesOf(shots, s.id)})`).join('\n')
  const measured = o.measured.length ? o.measured.map(f => `- ${f.section}: ${f.problem}`).join('\n') : '- nothing'
  return [
    'You check a one-page website made for a small business, as a careful designer would before the owner sees it.',
    `The pictures: ${ranges.join('; ')}.`,
    `The sections, top to bottom, with the pictures they appear in:\n${list}`,
    `Measured in the browser:\n${measured}`,
    o.fontsShown ? '' : 'The pictures show stand-in fonts (the page loads its own fonts from a host the camera may not open): do not judge the typefaces.',
    'Report what a visitor would see as wrong: text cut off, overlapping or hard to read on its background, things off the edge or making the page scroll sideways, pictures broken, blurry or badly cropped, sections that look empty or unfinished, crowded or uneven spacing, buttons too small on a phone, a section whose style does not match the rest. Do not judge the words, do not ask for new sections, do not report what is fine.',
    'Look at the phone pictures first. Their first screen should be calm: the name, one line and one main action, no crowd of buttons. Nothing may cover the content for good: report a bar, button or box that stays over the page as it scrolls, more than one box popping up at a time, and a coloured note longer than two lines or one without a way to close it.',
    `Answer with JSON only: {"findings":[{"section":"<section id from the list>","problem":"<one sentence a designer can act on>","severity":"high|medium|low"}]}. high: a visitor notices at once; medium: it looks off; low: polish. At most ${MOST_SEEN}; none is a fine answer.`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** The AI's answer as findings on the page's own sections. */
export function readLook(text: string, ids: ReadonlySet<string>): LookFinding[] {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return []
  let raw: unknown
  try {
    raw = JSON.parse(text.slice(start, end + 1))
  } catch {
    return []
  }
  const list = (raw as { findings?: unknown })?.findings
  if (!Array.isArray(list)) return []
  const out: LookFinding[] = []
  for (const f of list) {
    const o = (f ?? {}) as Record<string, unknown>
    const section = typeof o.section === 'string' ? o.section.trim() : ''
    const problem = typeof o.problem === 'string' ? o.problem.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
    const severity = o.severity === 'high' || o.severity === 'medium' || o.severity === 'low' ? o.severity : null
    if (ids.has(section) && problem && severity) out.push({ section, problem, severity })
    if (out.length >= MOST_SEEN) break
  }
  return out
}

/** The findings once each (the same problem on the same section counts once), worst first. */
export function mergeFindings(...lists: LookFinding[][]): LookFinding[] {
  const seen = new Set<string>()
  const out: LookFinding[] = []
  for (const f of lists.flat()) {
    const key = `${f.section}\n${f.problem.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(f)
  }
  return out.sort((a, b) => RANK[b.severity] - RANK[a.severity])
}

/** How bad a section looks: its findings weighed by severity. */
export const sectionScore = (findings: LookFinding[], id: string) => findings.filter(f => f.section === id).reduce((n, f) => n + RANK[f.severity], 0)

/** Up to `most` sections worth a repair (a high finding, or two medium ones), worst first, none of `skip`. */
export function toRepair(findings: LookFinding[], most = 3, skip: ReadonlySet<string> = new Set()): string[] {
  const ids = [...new Set(findings.map(f => f.section))].filter(id => !skip.has(id))
  return ids
    .filter(id => {
      const own = findings.filter(f => f.section === id)
      return own.some(f => f.severity === 'high') || own.filter(f => f.severity === 'medium').length >= 2
    })
    .sort((a, b) => sectionScore(findings, b) - sectionScore(findings, a))
    .slice(0, most)
}

/** The instruction for one section's repair. */
export function repairText(problems: LookFinding[]): string {
  const list = problems
    .slice(0, 6)
    .map(p => `- ${p.problem}`)
    .join('\n')
  return `A check of this section on a phone (390 px) and a computer (1280 px) found:\n${list}\nFix exactly these problems. Keep the look, the layout idea, the colours and every text as it is (the same words, read the same way); add no new text and no new section.`
}

/** One section repaired in the design's look; null when the AI could not make it. */
export async function repairSection(ctx: StudioCtx, page: PlannedPage, block: Block, problems: LookFinding[]): Promise<Block | null> {
  if (!problems.length || block.type !== 'code_section') return null
  return tweakSection(ctx, block, repairText(problems), page).catch(() => null)
}
