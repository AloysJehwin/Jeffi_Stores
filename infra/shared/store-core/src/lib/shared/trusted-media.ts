// Which addresses agent-written content may fetch by itself. A request hands its path and query to the
// host, so a made-up image address could carry store data out. The tenant wildcard of
// image-optimizer.json is left out: anyone can create a bucket with such a name.

import cfg from './image-optimizer.json'

const PLATFORM_HOSTS = cfg.hosts.filter(h => !h.includes('*'))

// Paths on our own origin that can redirect or fetch elsewhere.
const FORWARDING = /^\/+(api|_next)(\/|$)/i

function ownPath(url: URL): string | null {
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  // A leading `//` would be read as another host.
  const refused = url.search || url.pathname.startsWith('//') || path.includes('..') || FORWARDING.test(path)
  return refused ? null : url.pathname
}

/**
 * `input` as it may be loaded, or null: a plain file path on this origin, or https on a platform media
 * host or one of `hosts` (the store's own CDN and bucket).
 */
export function trustedMediaUrl(input: unknown, hosts: readonly string[] = []): string | null {
  if (typeof input !== 'string' || !input || /[\u0000- \u007f\\]/.test(input)) return null
  const origin = typeof window === 'undefined' ? 'http://app.invalid' : window.location.origin
  let url: URL
  try {
    url = new URL(input, origin)
  } catch {
    return null
  }
  if (url.username || url.password) return null
  if (url.origin === origin && url.protocol.startsWith('http')) return ownPath(url)
  const known = PLATFORM_HOSTS.includes(url.hostname) || hosts.includes(url.hostname)
  return url.protocol === 'https:' && !url.port && known ? url.href : null
}
