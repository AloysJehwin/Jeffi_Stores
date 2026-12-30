/**
 * `raw` as a path on this site, or null: for return addresses that arrive in a link (?redirect=, ?next=).
 * Parsed, not matched as text: browsers drop tabs and line breaks from an address and read "\" as "/".
 */
export function sameSitePath(raw: string | null | undefined): string | null {
  if (!raw?.startsWith('/')) return null
  try {
    const u = new URL(raw, 'http://site.invalid')
    // No "//" in the path: "/.//host" parses to "//host", and "/ta//host" becomes that once its language is taken off.
    return u.origin === 'http://site.invalid' && !u.pathname.includes('//') ? u.pathname + u.search + u.hash : null
  } catch {
    return null
  }
}
