// UPI payment links and web links for the QR maker.

const UPI_ID = /^[a-zA-Z0-9][a-zA-Z0-9.\-_]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/

export const isUpiId = (s: string) => UPI_ID.test(s.trim())

/** upi://pay?pa=...&pn=...&am=...&cu=INR&tn=... ; amount and note are left out when blank. */
export function upiLink({ pa, pn, am, tn }: { pa: string; pn: string; am?: number | null; tn?: string }): string {
  const q = [`pa=${encodeURIComponent(pa.trim())}`, `pn=${encodeURIComponent(pn.trim())}`]
  if (am != null && Number.isFinite(am) && am > 0) q.push(`am=${am.toFixed(2)}`)
  q.push('cu=INR')
  if (tn?.trim()) q.push(`tn=${encodeURIComponent(tn.trim())}`)
  return `upi://pay?${q.join('&')}`
}

/** A web link with https:// added when none was typed; null when it is not a usable http(s) address. */
export function normalizeWebLink(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
    return u.hostname.includes('.') ? u.toString() : null
  } catch {
    return null
  }
}
