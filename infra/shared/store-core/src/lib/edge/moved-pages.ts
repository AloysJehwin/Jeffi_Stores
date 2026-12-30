// Addresses without a page that the ready-made themes and the product page linked to: stores still have them.
const MOVED: Record<string, string> = {
  '/offers': '/products?onSale=1',
  '/legal/terms': '/legal/terms-and-conditions',
  '/policies/shipping': '/legal/shipping-policy',
  '/policies/returns': '/return-policy',
  '/policies/privacy': '/legal/privacy-policy',
  '/policies/terms': '/legal/terms-and-conditions',
}

/** The real address of a moved shop page with the query it came with, or null. Any other policy: the list of them. */
export function movedPage(pathname: string, search = ''): string | null {
  const to = Object.hasOwn(MOVED, pathname) ? MOVED[pathname] : /^\/policies(?:\/[^/]+)?$/.test(pathname) ? '/legal' : null
  const query = search.replace(/^\?/, '')
  return to && query ? `${to}${to.includes('?') ? '&' : '?'}${query}` : to
}
