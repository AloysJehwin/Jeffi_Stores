// The shop name a visitor types on the first page, carried through sign-up (?name=) into the store step.

export const STORE_NAME_MAX = 80

/** A store's address label as the setup wizard makes it: 'Café Asha' → 'cafe-asha'. */
export function storeSlug(s: string): string {
  return s
    .toLowerCase()
    .trim()
    // 'Café' → 'cafe': NFKD splits off the accent, which is then dropped.
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
}

export const ABOUT_MAX = 300

// eslint-disable-next-line no-control-regex
const oneLine = (raw: string, max: number) => raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() || null

/** ?name= as a shop name: no control characters, single spaces, at most STORE_NAME_MAX; null when nothing is left. */
export const typedStoreName = (raw: unknown): string | null => (typeof raw === 'string' ? oneLine(raw, STORE_NAME_MAX) : null)

/** ?about=: what the visitor wrote about their shop, the same way. */
export const typedAbout = (raw: unknown): string | null => (typeof raw === 'string' ? oneLine(raw, ABOUT_MAX) : null)
