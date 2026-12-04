import { createSign } from 'node:crypto'
import { googleHostAllowed } from './connector-hosts'
import { ConnectorRefused, excerpt, failed, logSend, post, resolveField, textOf } from './connector-send'
import type { NodeExecutor } from './types'

// sheets.append: a service-account key (a {{secrets.NAME}} holding its JSON) signs a short-lived RS256 JWT, Google's token
// endpoint swaps it for an access token, and values:append adds one row. Nothing is cached or stored; the key, the JWT and
// the token only go to the redaction list.

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token'
const SHEET_ID = /^[A-Za-z0-9_-]{8,100}$/
const MAX_CELLS = 100
const MAX_CELL = 5000
const b64url = (b: Buffer | string): string => Buffer.from(b).toString('base64url')

interface ServiceAccount {
  client_email: string
  private_key: string
  token_uri: string
}

function parseKey(json: string): ServiceAccount {
  let k: Record<string, unknown>
  try {
    k = JSON.parse(json)
  } catch {
    throw new ConnectorRefused('bad_credentials', 'The credentials are not a service-account key (JSON)')
  }
  const email = typeof k?.client_email === 'string' ? k.client_email : ''
  const key = typeof k?.private_key === 'string' ? k.private_key : ''
  if (!email || !key.includes('PRIVATE KEY')) throw new ConnectorRefused('bad_credentials', 'The key needs client_email and private_key')
  const uri = typeof k.token_uri === 'string' && k.token_uri ? k.token_uri : DEFAULT_TOKEN_URI
  if (!googleHostAllowed(uri)) throw new ConnectorRefused('host_not_allowed', 'The key’s token_uri must be on googleapis.com')
  return { client_email: email, private_key: key, token_uri: uri }
}

/** The signed assertion Google exchanges for an access token (RS256, valid for an hour). */
export function signJwt(acct: ServiceAccount, nowSec: number): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({ iss: acct.client_email, scope: SCOPE, aud: acct.token_uri, iat: nowSec, exp: nowSec + 3600 }))
  const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(acct.private_key)
  return `${head}.${claims}.${b64url(sig)}`
}

/** One cell: text as given, numbers and booleans as they are, anything else as JSON. A leading = is kept as text, not run as a formula. */
export function cellOf(v: unknown): string | number | boolean {
  if (v == null) return ''
  if (typeof v === 'number' || typeof v === 'boolean') return v
  const s = (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, MAX_CELL)
  return s.startsWith('=') ? `'${s}` : s
}

const rangeOf = (sheet: string): string => (/^[A-Za-z0-9_]+$/.test(sheet) ? sheet : `'${sheet.replace(/'/g, "''")}'`)

export const sheetsAppend: NodeExecutor = {
  async execute(ctx) {
    const started = Date.now()
    const secrets: string[] = []
    let host = 'sheets.googleapis.com'
    try {
      const id = resolveField(ctx.config.spreadsheetId, secrets)
      if (!id) throw new ConnectorRefused('spreadsheet_id_required', 'Spreadsheet ID is required')
      if (!SHEET_ID.test(id)) throw new ConnectorRefused('bad_spreadsheet_id', 'That is not a spreadsheet ID (the long part of its URL)')
      const raw = ctx.config.values
      const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.values(raw as Record<string, unknown>) : []
      if (!row.length) throw new ConnectorRefused('values_required', 'Add at least one column to append')
      if (row.length > MAX_CELLS) throw new ConnectorRefused('too_many_values', `At most ${MAX_CELLS} columns`)
      const sheet = textOf(ctx.config.sheet) || 'Sheet1'
      if (sheet.length > 100) throw new ConnectorRefused('bad_sheet', 'The sheet name is too long')
      if (typeof ctx.config.credentials !== 'string' || !ctx.config.credentials.trim()) throw new ConnectorRefused('credentials_required', 'Credentials are required')

      const json = resolveField(ctx.config.credentials, secrets)
      secrets.push(json)
      const acct = parseKey(json)
      secrets.push(acct.private_key)
      const jwt = signJwt(acct, Math.floor(ctx.now.getTime() / 1000))
      secrets.push(jwt)

      host = new URL(acct.token_uri).host
      const form = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }).toString()
      const tok = await post(acct.token_uri, form, { 'content-type': 'application/x-www-form-urlencoded' }, ctx.signal)
      let access = ''
      try {
        access = String(JSON.parse(tok.body)?.access_token ?? '')
      } catch {
        /* not JSON */
      }
      if (access) secrets.push(access)
      if (tok.status < 200 || tok.status >= 300 || !access) {
        const detail = `token_http_${tok.status}${tok.body ? `: ${excerpt(tok.body, secrets)}` : ''}`
        logSend('Google Sheets', host, tok.status, detail, started, secrets)
        return { kind: 'next', port: 'error', output: { ok: false, status: tok.status, error: detail } }
      }

      host = 'sheets.googleapis.com'
      const url = `https://${host}/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(rangeOf(sheet))}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`
      const res = await post(url, JSON.stringify({ values: [row.map(cellOf)] }), { authorization: `Bearer ${access}` }, ctx.signal)
      const ok = res.status >= 200 && res.status < 300
      const detail = ok ? null : `http_${res.status}${res.body ? `: ${excerpt(res.body, secrets)}` : ''}`
      logSend('Google Sheets', host, res.status, detail, started, secrets)
      return ok ? { kind: 'next', port: 'ok', output: { ok: true, status: res.status } } : { kind: 'next', port: 'error', output: { ok: false, status: res.status, error: detail } }
    } catch (e) {
      const { result, error } = failed(e, secrets)
      logSend('Google Sheets', host, null, error, started, secrets)
      return result
    }
  },
}
