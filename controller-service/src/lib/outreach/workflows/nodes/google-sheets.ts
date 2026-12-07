import { ConnectorRefused, excerpt, failed, logSend, post, resolveField, textOf } from './connector-send'
import { GoogleTokenError, mintGoogleToken, parseServiceAccountKey, SCOPES } from './google-token'
import type { NodeExecutor } from './types'

export { signJwt } from './google-token'

// sheets.append: a service-account key (a {{secrets.NAME}} holding its JSON) signs a short-lived RS256 JWT (google-token.ts),
// Google's token endpoint swaps it for an access token, and values:append adds one row. Nothing is cached or stored; the key,
// the JWT and the token only go to the redaction list.

const SHEET_ID = /^[A-Za-z0-9_-]{8,100}$/
const MAX_CELLS = 100
const MAX_CELL = 5000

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
      const acct = parseServiceAccountKey(json)
      secrets.push(acct.private_key)

      host = new URL(acct.token_uri).host
      let access = ''
      try {
        access = (await mintGoogleToken({ kind: 'service_account', key: acct }, [SCOPES.sheets], ctx.now, async (u, form) => {
          const tok = await post(u, form, { 'content-type': 'application/x-www-form-urlencoded' }, ctx.signal)
          try {
            const t = String(JSON.parse(tok.body)?.access_token ?? '')
            if (t) secrets.push(t)
          } catch {
            /* not JSON */
          }
          return tok
        })).token
      } catch (e) {
        if (!(e instanceof GoogleTokenError)) throw e
        const detail = `token_http_${e.status}${e.body ? `: ${excerpt(e.body, secrets)}` : ''}`
        logSend('Google Sheets', host, e.status, detail, started, secrets)
        return { kind: 'next', port: 'error', output: { ok: false, status: e.status, error: detail } }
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
