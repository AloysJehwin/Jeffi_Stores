// Links into the admin from outside it (mails, WhatsApp) go through its hand-over page, /open?to=<path> on an admin
// host (/admin/open locally), which gives the page to an admin already open (components/admin/pwa/OpenHandoff).

// Our admin hosts serve the panel at their root (lib/shared/admin-path): the platform's admin.<root> and a store's
// admin-<slug>.<root>, admin.localhost and admin-<slug>.localhost in dev. Any other admin.* host is another company's
// (admin.google.com) or a shop's own domain. Mail links are built on PLATFORM_DOMAIN, hosts read PLATFORM_ROOT_DOMAIN.
const roots = () => {
  const env = [process.env.PLATFORM_ROOT_DOMAIN, process.env.PLATFORM_DOMAIN].filter((r): r is string => !!r)
  return [...(env.length ? env : ['jeffistores.in']), 'localhost'].map(r => r.toLowerCase())
}
const ourAdminHost = (host: string) =>
  roots().some(r => host === `admin.${r}` || (host.endsWith(`.${r}`) && /^admin-[a-z0-9-]+$/.test(host.slice(0, -r.length - 1))))

// The bare panel, sign-in, invitations, one-time links, files and the API open where they point.
const ROOT = /^\/(?:admin\/?)?$/
const DIRECT = /^\/(?:admin\/)?(?:open|login|logout|auth|invite|accept|verify|reset|api|offline|sw\.js|app\.webmanifest|app-icon|_next)(?:[/?#.]|$)/i
const ONE_TIME = /[?&](?:token|code|otp|sig|signature|key|invite)=/i

const OPEN_PAGE = /^\/(?:admin\/)?open\/?$/

/** The hand-over page itself (on an admin host or under /admin). */
export const isOpenPage = (pathname: string) => OPEN_PAGE.test(pathname)

/** A tab that may take a link: not the hand-over page, the sign-in page or the offline page. */
export const takesLinks = (pathname: string) => !/^\/(?:admin\/)?(?:open|login|offline)\/?$/.test(pathname)

/** A path as a query value: what a query can't hold escaped, slashes kept so the link stays readable. */
const asQuery = (path: string) => encodeURIComponent(path).replace(/%2F/gi, '/').replace(/'/g, '%27')

/** The hand-over link for a link to an admin page; any other link as it is. */
export function viaOpen(href: string): string {
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return href
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !ourAdminHost(u.hostname) || u.username || u.password) return href
  if (ROOT.test(u.pathname) || DIRECT.test(u.pathname) || ONE_TIME.test(u.search)) return href
  return `${u.origin}/open?to=${asQuery(u.pathname + u.search + u.hash)}`
}

const ATTR = /(\bhref\s*=\s*)(["'])(https?:\/\/[^"'\s>]+)\2/gi

/** HTML with its links into the admin through the hand-over page. */
export function viaOpenLinks(html: string): string {
  return html.replace(ATTR, (all, attr: string, q: string, url: string) => {
    const raw = url.replace(/&amp;/g, '&')
    const next = viaOpen(raw)
    return next === raw ? all : `${attr}${q}${next}${q}`
  })
}

const BARE = /https?:\/\/admin[.-][^\s<>"'()[\]]+/gi

/** Text with its links into the admin through the hand-over page; a full stop after a link stays outside it. */
export function viaOpenText(text: string): string {
  return text.replace(BARE, url => {
    const tail = url.match(/[.,;:!?]+$/)?.[0] ?? ''
    const raw = (tail ? url.slice(0, -tail.length) : url).replace(/&amp;/g, '&')
    const next = viaOpen(raw)
    return next === raw ? url : next + tail
  })
}

/** Message variables with their links into the admin through the hand-over page. */
export function viaOpenVars<T extends Record<string, unknown> | undefined>(vars: T): T {
  if (!vars) return vars
  let changed = false
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(vars)) {
    out[k] = typeof v === 'string' ? viaOpenText(v) : v
    if (out[k] !== v) changed = true
  }
  return (changed ? out : vars) as T
}

/** Where a hand-over may go: a path on this site, never another site or the hand-over page itself; else null. */
export function openTarget(raw: string | null | undefined, origin: string): string | null {
  if (!raw || raw[0] !== '/' || raw.startsWith('//') || raw.includes('\\')) return null
  let u: URL
  try {
    u = new URL(raw, origin)
  } catch {
    return null
  }
  if (u.origin !== origin || isOpenPage(u.pathname)) return null
  return u.pathname + u.search + u.hash
}

/** The page an installed-app launch asks for: a hand-over link's target, or the launched page itself. */
export function launchTarget(href: string | null | undefined, origin: string): string | null {
  if (!href) return null
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return null
  }
  if (u.origin !== origin) return null
  return isOpenPage(u.pathname) ? openTarget(u.searchParams.get('to'), origin) : u.pathname + u.search + u.hash
}
