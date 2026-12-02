// The platform pages that moved from the store admin to controller.<root>, and where each went.
// Pure: middleware answers the old URLs with a 308 to the result.

const SECTION: Record<string, string> = {
  customers: '/tenants',
  instances: '/instances',
  billing: '/billing',
  'store-status': '/store-status',
}

/** The controller URL (path + query) for an old admin-host platform URL, or null when the path was never one. */
export function controllerPathFor(pathname: string, search = ''): string | null {
  const p = pathname.replace(/^\/admin(?=\/|$)/, '') || '/'
  const sp = new URLSearchParams(search)
  const q = (s: URLSearchParams) => (s.size ? `?${s}` : '')
  if (p === '/settings/ai-pricing' || p.startsWith('/settings/ai-pricing/') || p === '/ecom/ai-pricing') return '/pricing?tab=ai'
  if (p === '/settings/compute-pricing' || p === '/ecom/server-pricing') return '/pricing'
  if (p !== '/ecom' && !p.startsWith('/ecom/')) return null
  const rest = p.slice('/ecom'.length)
  if (!rest || rest === '/') return '/'
  const m = rest.match(/^\/(customers|instances|billing|store-status)(?:\/([^/]+))?(?:\/view)?$/)
  if (m) return `${SECTION[m[1]]}${m[2] ? `/${m[2]}` : ''}${q(sp)}`
  if (rest === '/domains' || rest === '/google-ads') return `${rest}${q(sp)}`
  if (rest === '/outreach' || rest.startsWith('/outreach/')) {
    // Outreach became Workflows; its Program tab became Executions.
    if (sp.get('tab') === 'program') sp.set('tab', 'executions')
    return `/workflows${rest.slice('/outreach'.length)}${q(sp)}`
  }
  if (rest === '/configuration') {
    const tab = sp.get('tab')
    if (tab === 'overrides') return '/providers?tab=overrides'
    if (tab === 'providers') return '/providers'
    return tab === 'messaging' || tab === 'message-pricing' ? `/pricing?tab=${tab}` : '/pricing'
  }
  return '/'
}

/** controller.<root> for a request host, keeping a dev port. */
export function controllerHostFor(host: string, root: string): string {
  const [name, port] = host.toLowerCase().split(':')
  return name === 'localhost' || name.endsWith('.localhost') ? `controller.localhost${port ? `:${port}` : ''}` : `controller.${root}`
}
