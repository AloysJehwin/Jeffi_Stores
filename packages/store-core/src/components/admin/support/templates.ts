import type { TemplateOption } from '@/lib/support/inbox-types'

export interface TemplateList {
  provider: 'twilio' | 'aws' | 'meta' | null
  templates: TemplateOption[]
}

// One fetch per inbox mount: the inbox resets it on mount, so a fresh visit sees newly approved templates.
const cache = new Map<string, Promise<TemplateList>>()

export const resetTemplateCache = () => {
  cache.clear()
}

export function loadTemplates(base = '/api/admin/support'): Promise<TemplateList> {
  return loadTemplatesFrom(`${base}/templates`)
}

/** A list from any URL that answers { provider, templates } (the controller's list for one number). */
export function loadTemplatesFrom(url: string): Promise<TemplateList> {
  let hit = cache.get(url)
  if (!hit) {
    hit = fetch(url)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d?.error || 'Could not load templates')
        return { provider: d.provider ?? null, templates: (d.templates ?? []) as TemplateOption[] }
      })
      .catch(e => {
        cache.delete(url)
        throw e
      })
    cache.set(url, hit)
  }
  return hit
}

const TOKEN = /\{\{\s*([\w.]+)\s*\}\}/g

/** The placeholders of a template body, in order of first use ("1", "2", or names). */
export function bodyTokens(body: string): string[] {
  const out: string[] = []
  for (const m of body.matchAll(TOKEN)) if (!out.includes(m[1])) out.push(m[1])
  return out
}

/** The key the API expects for the i-th placeholder: the template's variable name when it lists one, else the token. */
export function variableKeys(t: Pick<TemplateOption, 'body' | 'variables'>): string[] {
  const tokens = bodyTokens(t.body)
  return tokens.map((tok, i) => (t.variables.length === tokens.length && t.variables[i] ? t.variables[i] : tok))
}

/** The body with filled placeholders (keyed by token) substituted; empty ones stay as {{n}}. */
export const fillBody = (body: string, values: Record<string, string>): string => body.replace(TOKEN, (_, tok: string) => values[tok]?.trim() || `{{${tok}}}`)

export const firstNameOf = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || ''
