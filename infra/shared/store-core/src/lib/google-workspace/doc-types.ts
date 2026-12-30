// Client-safe Google Docs helpers.

export const MAX_DOC_CHARS = 100_000

export interface DocLink {
  docId: string
  title: string
  url: string
}

/** product:<id>:description, quotation:<id>:notes, page-block:<id>:<field> */
export const isDocKey = (v: unknown): v is string => typeof v === 'string' && /^(product|quotation|page-block):[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_]{1,40}$/.test(v)
/** A review sign-in keeps its own doc links, so it never replaces the store's. */
export const docKeyFor = (key: string, review?: boolean) => (review ? `review:${key}` : key)

export const docUrl = (id: string) => `https://docs.google.com/document/d/${id}/edit`

/** A document id from its address, or the id itself. */
export function docIdFrom(input: string): string | null {
  const v = input.trim()
  const m = /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,200})/.exec(v)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{20,200}$/.test(v) ? v : null
}
