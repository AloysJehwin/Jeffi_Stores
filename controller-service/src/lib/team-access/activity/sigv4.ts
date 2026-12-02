import crypto from 'crypto'

// Minimal AWS Signature Version 4 (header auth) for the CloudTrail LookupEvents call; there is no CloudTrail SDK client.

export interface SigV4Input {
  method: string
  url: string
  headers?: Record<string, string>
  body?: string
  region: string
  service: string
  credentials: { accessKeyId: string; secretAccessKey: string; sessionToken?: string }
  date?: Date
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
const hmac = (key: crypto.BinaryLike, s: string) => crypto.createHmac('sha256', key).update(s).digest()
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/** Headers to send: the given ones plus x-amz-date, x-amz-security-token (when set) and Authorization. Host is signed, not returned (fetch sets it). */
export function signV4(i: SigV4Input): Record<string, string> {
  const u = new URL(i.url)
  const amzDate = (i.date ?? new Date()).toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = amzDate.slice(0, 8)
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(i.headers ?? {})) out[k.toLowerCase()] = v
  out['x-amz-date'] = amzDate
  if (i.credentials.sessionToken) out['x-amz-security-token'] = i.credentials.sessionToken

  const signed: Record<string, string> = { ...out, host: u.host }
  const names = Object.keys(signed).sort()
  const canonicalHeaders = names.map(n => `${n}:${signed[n].trim().replace(/\s+/g, ' ')}\n`).join('')
  const signedHeaders = names.join(';')
  const path = u.pathname.split('/').map(seg => enc(decodeURIComponent(seg))).join('/') || '/'
  const query = [...u.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&')
  const canonical = [i.method.toUpperCase(), path, query, canonicalHeaders, signedHeaders, sha256(i.body ?? '')].join('\n')

  const scope = `${day}/${i.region}/${i.service}/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')
  const key = hmac(hmac(hmac(hmac(`AWS4${i.credentials.secretAccessKey}`, day), i.region), i.service), 'aws4_request')
  const signature = crypto.createHmac('sha256', key).update(toSign).digest('hex')
  out.authorization = `AWS4-HMAC-SHA256 Credential=${i.credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return out
}
