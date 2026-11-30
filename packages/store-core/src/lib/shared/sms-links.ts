// SMS links use the DLT-registered short-URL CTA, https://img.<root>/JEFFIS/<code>. DLT scrubs every link against
// that fixed prefix, and a ShortURL CTA must carry the sender header in its path. Pure: middleware loads it.

export const SMS_LINK_HEADER = 'JEFFIS'

/** Set by middleware on a rewritten /JEFFIS/<code> request (a route handler doesn't see the rewrite's query). */
export const SMS_LINK_REQUEST_HEADER = 'x-jeffi-sms-link'

const CODE = /^[A-Za-z0-9_-]{4,32}$/
const PREFIX = new RegExp(`^/${SMS_LINK_HEADER}(?:/([^/]*))?/?$`)

/** The code in /JEFFIS/<code>; '' for the bare prefix; null for any other path or a malformed code. */
export function smsLinkCode(pathname: string): string | null {
  const m = pathname.match(PREFIX)
  if (!m) return null
  if (!m[1]) return ''
  return CODE.test(m[1]) ? m[1] : null
}

/** The SMS link for a short-link code on the platform's img host. */
export const smsLinkUrl = (base: string, code: string) => `${base.replace(/\/+$/, '')}/${SMS_LINK_HEADER}/${code}`

/** The platform site behind img.<root>, where the bare prefix and unknown SMS codes land (the CTA's actual URL). */
export function imgHostHome(hostname: string, port = ''): string {
  const [name, hostPort] = hostname.split(',')[0].trim().split(':')
  const h = name.replace(/^img\./i, '')
  const p = hostPort || port
  const local = h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1'
  return local ? `http://${h}${p ? `:${p}` : ''}/` : `https://${h}/`
}
