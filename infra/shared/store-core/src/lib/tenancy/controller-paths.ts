// The platform pages that moved from the store admin to controller.<root>, and where each went.
// Pure: middleware answers the old URLs with a 308 to the result.
import { publicControllerHost } from './admin-host'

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
  // Outreach became Workflows, its Program tab Executions. The controller's alerts in the admin bell name these pages without /ecom.
  const outreach = p.match(/^(?:\/ecom)?\/outreach(?:\/workflows(?=\/|$))?(\/.*)?$/)
  if (outreach) {
    if (sp.get('tab') === 'program') sp.set('tab', 'executions')
    return `/workflows${outreach[1] ?? ''}${q(sp)}`
  }
  if (/^\/workflows(?:\/|$)/.test(p)) return `${p}${q(sp)}`
  if (p !== '/ecom' && !p.startsWith('/ecom/')) return null
  const rest = p.slice('/ecom'.length)
  if (!rest || rest === '/') return '/'
  const m = rest.match(/^\/(customers|instances|billing|store-status)(?:\/([^/]+))?(?:\/view)?$/)
  if (m) return `${SECTION[m[1]]}${m[2] ? `/${m[2]}` : ''}${q(sp)}`
  if (rest === '/domains' || rest === '/google-ads') return `${rest}${q(sp)}`
  if (rest === '/configuration') {
    const tab = sp.get('tab')
    if (tab === 'overrides') return '/providers?tab=overrides'
    if (tab === 'providers') return '/providers'
    return tab === 'messaging' || tab === 'message-pricing' ? `/pricing?tab=${tab}` : '/pricing'
  }
  return '/'
}

/** controller.<root> for a request host, keeping a dev port; CONTROLLER_PUBLIC_URL's host where one is set. */
export function controllerHostFor(host: string, root: string): string {
  const [name, port] = host.toLowerCase().split(':')
  if (name === 'localhost' || name.endsWith('.localhost')) return `controller.localhost${port ? `:${port}` : ''}`
  return publicControllerHost() || `controller.${root}`
}
