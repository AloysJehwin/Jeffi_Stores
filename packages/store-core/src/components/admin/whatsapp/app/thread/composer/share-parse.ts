export interface LatLng {
  lat: number
  lng: number
}

const inRange = (lat: number, lng: number): LatLng | null => (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null)
const pair = (s: string): LatLng | null => {
  const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*(?:,|\s)\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s)
  return m ? inRange(Number(m[1]), Number(m[2])) : null
}

/** "lat, lng" or a Google Maps link carrying the coordinates (@lat,lng, !3d!4d, q= / ll= / query=). Short links can't be read. */
export function parseLocation(input: string): LatLng | null {
  const s = input.trim()
  if (!s) return null
  const direct = pair(s)
  if (direct) return direct
  if (!/^https?:\/\//i.test(s)) return null
  const dec = (() => {
    try {
      return decodeURIComponent(s)
    } catch {
      return s
    }
  })()
  const at = /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/.exec(dec)
  if (at) return inRange(Number(at[1]), Number(at[2]))
  const bang = /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/.exec(dec)
  if (bang) return inRange(Number(bang[1]), Number(bang[2]))
  try {
    const u = new URL(s)
    for (const k of ['q', 'query', 'll', 'center', 'destination']) {
      const v = u.searchParams.get(k)
      const p = v ? pair(v.replace(/\+/g, ' ')) : null
      if (p) return p
    }
  } catch {
    /* not a URL */
  }
  return null
}

/** Strips spaces, dashes and brackets; keeps a leading +. Null when it is not a plausible number. */
export function cleanPhone(raw: string): string | null {
  const t = raw.trim()
  const digits = t.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null
  return t.startsWith('+') ? `+${digits}` : digits
}
