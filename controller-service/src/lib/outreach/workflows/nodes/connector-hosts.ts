// Pure helpers shared by the chat and sheet connectors, their dry runs and their editor checks (no node: imports).

export type ChatApp = 'slack' | 'discord' | 'teams'

export const SECRET_REF = /\{\{\s*secrets\.([A-Z][A-Z0-9_]*)\s*\}\}/g

/** The secret names a field refers to, in order. */
export const secretNames = (v: unknown): string[] => (typeof v === 'string' ? [...v.matchAll(SECRET_REF)].map(m => m[1]) : [])

export const stripSecretRefs = (s: string): string => s.replace(SECRET_REF, '')

const HOSTS: Record<ChatApp, { hosts: string[]; suffixes: string[]; prefix: string; help: string }> = {
  slack: { hosts: ['hooks.slack.com'], suffixes: [], prefix: '/services/', help: 'hooks.slack.com' },
  discord: { hosts: ['discord.com', 'discordapp.com'], suffixes: [], prefix: '/api/webhooks/', help: 'discord.com/api/webhooks/ or discordapp.com/api/webhooks/' },
  teams: { hosts: [], suffixes: ['.webhook.office.com', '.logic.azure.com'], prefix: '', help: '*.webhook.office.com or *.logic.azure.com' },
}

export const allowedHostsHelp = (app: ChatApp): string => HOSTS[app].help

/** True for an https webhook URL on the app's own hosts (and path, where the app has one). */
export function webhookAllowed(app: ChatApp, raw: string): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  const h = HOSTS[app]
  const host = u.hostname.toLowerCase()
  if (u.protocol !== 'https:' || u.username || u.password) return false
  if (!(h.hosts.includes(host) || h.suffixes.some(s => host.endsWith(s)))) return false
  return !h.prefix || u.pathname.startsWith(h.prefix)
}

export const googleHostAllowed = (raw: string): boolean => {
  try {
    const u = new URL(raw)
    const host = u.hostname.toLowerCase()
    return u.protocol === 'https:' && !u.username && !u.password && (host === 'googleapis.com' || host.endsWith('.googleapis.com'))
  } catch {
    return false
  }
}

/** How a field shows in a dry run or a log: a lone {{secrets.NAME}} by its name, a literal URL by its host only (the path is the key). */
export function safeTarget(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) return ''
  const names = secretNames(s)
  if (names.length) return names.map(n => `{{secrets.${n}}}`).join(' ')
  try {
    return new URL(s).host
  } catch {
    return '(not a URL)'
  }
}
