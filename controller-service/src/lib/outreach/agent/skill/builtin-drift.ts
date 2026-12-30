import { BUILTIN_SKILLS } from './builtin'

/** A version's script date and serial ("…/2026-12-29.1" → 20261229.001), else the day it was saved; 0 when neither. */
function stamp(content: string, savedAt?: string | null): number {
  const m = /^script_version:\s*\S*?(\d{4})-(\d{2})-(\d{2})(?:\.(\d+))?\s*$/m.exec(content)
  if (m) return Number(`${m[1]}${m[2]}${m[3]}`) + Number(m[4] ?? 0) / 1000
  const d = savedAt ? /^(\d{4})-(\d{2})-(\d{2})/.exec(savedAt) : null
  return d ? Number(`${d[1]}${d[2]}${d[3]}`) : 0
}

const scriptOf = (content: string) => /^script_version:\s*(\S+)\s*$/m.exec(content)?.[1] ?? null

/**
 * The built-in text of this agent when it is newer than the current version (an upload wins over the built-in one,
 * so an old upload hides every later change). Shown on the agent's page; nothing is replaced by itself.
 */
export function builtinNewer(slug: string, current: { content: string; created_at?: string | null } | null): { builtin: string | null; current: string | null; content: string } | null {
  const b = BUILTIN_SKILLS.find(s => s.slug === slug)
  if (!b || !current || current.content.trim() === b.content.trim()) return null
  const mine = stamp(b.content)
  if (!mine || mine <= stamp(current.content, current.created_at)) return null
  return { builtin: scriptOf(b.content), current: scriptOf(current.content) ?? current.created_at?.slice(0, 10) ?? null, content: b.content }
}
