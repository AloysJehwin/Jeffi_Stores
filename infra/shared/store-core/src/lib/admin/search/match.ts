import type { AdminSearchEntry } from './types'

export interface FuzzyMatch {
  score: number
  /** Matched character positions in the text, for highlighting. */
  indices: number[]
}

const isWordStart = (text: string, i: number) => i === 0 || /[\s\-_/&›·(]/.test(text[i - 1])

/** Substring hits beat scattered ones; word starts and runs score higher. Null when not every char matches in order. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  if (!q) return { score: 0, indices: [] }
  const at = t.indexOf(q)
  if (at >= 0) {
    // Prefer a hit that starts a word ("pl" in "P&L Statement" over "sample").
    let best = at
    for (let i = at; i >= 0; i = t.indexOf(q, i + 1)) {
      if (isWordStart(t, i)) {
        best = i
        break
      }
    }
    const score = 100 + (best === 0 ? 40 : isWordStart(t, best) ? 25 : 0) + (q.length === t.length ? 30 : 0) - t.length * 0.1
    return { score, indices: Array.from({ length: q.length }, (_, k) => best + k) }
  }
  const indices: number[] = []
  let score = 0
  let run = 0
  let ti = 0
  for (const ch of q) {
    if (ch === ' ') continue
    const found = t.indexOf(ch, ti)
    if (found < 0) return null
    run = indices.length && found === indices[indices.length - 1] + 1 ? run + 1 : 0
    score += 1 + (isWordStart(t, found) ? 8 : 0) + run * 4 - Math.min(found - ti, 10) * 0.5
    indices.push(found)
    ti = found + 1
  }
  return { score, indices }
}

export interface RankedEntry {
  entry: AdminSearchEntry
  score: number
  /** Positions in entry.label to highlight. */
  indices: number[]
}

const KIND_BONUS: Record<AdminSearchEntry['kind'], number> = { page: 6, tab: 2, action: 3, component: 0 }

// The whole query as the label, or inside it, beats words found across label, page and keywords.
const EXACT_BONUS = 60
const PHRASE_BONUS = 25

/** Each query word must match the label, the parent page, a keyword or the group. */
export function rankEntries(query: string, entries: AdminSearchEntry[], recentIds: string[] = []): RankedEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const phrase = words.join(' ')
  const out: RankedEntry[] = []
  for (const entry of entries) {
    let total = 0
    const indices = new Set<number>()
    let ok = true
    for (const w of words) {
      const label = fuzzyMatch(w, entry.label)
      const parent = entry.parent ? fuzzyMatch(w, entry.parent) : null
      const kw = (entry.keywords || []).reduce<number>((best, k) => {
        const m = fuzzyMatch(w, k)
        return m && m.score >= 100 ? Math.max(best, m.score * 0.7) : best
      }, 0)
      const group = entry.group ? fuzzyMatch(w, entry.group) : null
      const groupScore = group && group.score >= 100 ? group.score * 0.4 : 0
      const parentScore = parent ? parent.score * 0.8 : 0
      const labelScore = label ? label.score : 0
      const best = Math.max(labelScore, parentScore, kw, groupScore)
      // Scattered letters across a long label are noise; demand at least a word-start hit.
      if (best < 12) {
        ok = false
        break
      }
      if (label && labelScore === best) label.indices.forEach(i => indices.add(i))
      total += best
    }
    if (!ok) continue
    const recent = recentIds.indexOf(entry.id)
    const label = entry.label.toLowerCase().replace(/\s+/g, ' ').trim()
    total += label === phrase ? EXACT_BONUS : words.length > 1 && label.includes(phrase) ? PHRASE_BONUS : 0
    total += KIND_BONUS[entry.kind] + (recent >= 0 ? 20 - recent : 0)
    out.push({ entry, score: total, indices: [...indices].sort((a, b) => a - b) })
  }
  return out.sort((a, b) => b.score - a.score)
}
