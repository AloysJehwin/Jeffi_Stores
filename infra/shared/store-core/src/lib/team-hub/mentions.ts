export interface Mentionable {
  adminId: string
  name: string
  email?: string
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * `@name` against the channel's members: the longest member name (or email local part) that follows an @ at a word
 * start wins, so "@Asha Rao hi" matches Asha Rao and not an Asha. Returns each matched admin once.
 */
export function parseMentions(body: string, members: Mentionable[]): string[] {
  const found = new Set<string>()
  const text = body.toLowerCase()
  const keys = members
    .flatMap(m => [m.name, m.email?.split('@')[0] ?? ''].filter(Boolean).map(k => ({ id: m.adminId, key: norm(k) })))
    .filter(k => k.key)
    .sort((a, b) => b.key.length - a.key.length)
  for (let i = text.indexOf('@'); i !== -1; i = text.indexOf('@', i + 1)) {
    if (i > 0 && /[\w@]/.test(text[i - 1])) continue
    const rest = norm(text.slice(i + 1))
    const hit = keys.find(k => rest.startsWith(k.key) && !/\w/.test(rest[k.key.length] ?? ' '))
    if (hit) found.add(hit.id)
  }
  return [...found]
}
