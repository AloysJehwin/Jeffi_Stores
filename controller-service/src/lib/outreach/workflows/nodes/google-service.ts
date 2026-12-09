import { resolveSecrets } from '../secrets'
import type { NodeResult } from '../types'
import { CALENDAR_EXECUTORS } from './calendar'
import { ConnectorRefused } from './connector-send'
import { failureOf, googleSession } from './google-client'
import { GMAIL_EXECUTORS } from './gmail'
import { cellOf, sheetsAppend } from './google-sheets'
import { SCOPES } from './google-token'
import type { NodeContext, NodeExecutor } from './types'

// The Gmail, Google Calendar and Google Sheets service nodes (n8n style): the `operation` picks what runs, and each operation is
// the executor the older one-node-per-action types ran, so an old node and its replacement do exactly the same thing. These
// nodes are not in library/dry.ts, so a write here answers a dry run itself (nothing sent, what would be).

const isDry = (ctx: NodeContext): boolean => !!(ctx.dry || ctx.run?.is_dry)
const text = (v: unknown, max = 300): string => String(v ?? '').slice(0, max)

function dryWrite(ctx: NodeContext, operation: string, wouldDo: Record<string, unknown>): NodeResult {
  return { kind: 'next', port: 'ok', output: { dry: true, ok: true, sent: false, wouldDo: { channel: 'google', operation, connection: text(ctx.config.connectionId, 40), ...wouldDo } } }
}

interface Op {
  /** The older executor this operation is. */
  type: string
  /** The config that executor reads, from the node's. */
  config?: (c: Record<string, any>) => Record<string, unknown>
  /** What a dry run says it would do; a write has this, a read does not. */
  dry?: (c: Record<string, any>) => Record<string, unknown>
}

function serviceNode(table: Record<string, NodeExecutor>, ops: Record<string, Op>): NodeExecutor {
  return {
    async execute(ctx) {
      const operation = String(ctx.config.operation ?? '')
      const op = Object.prototype.hasOwnProperty.call(ops, operation) ? ops[operation] : undefined
      const exec = op ? table[op.type] : undefined
      if (!op || !exec) return { kind: 'fail', error: 'unknown_operation' }
      if (op.dry && isDry(ctx)) return dryWrite(ctx, operation, op.dry(ctx.config))
      return exec.execute({ ...ctx, config: op.config ? { ...ctx.config, ...op.config(ctx.config) } : ctx.config })
    },
  }
}

export const googleGmail = serviceNode(GMAIL_EXECUTORS, {
  send: { type: 'gmail.send', dry: c => ({ to: text(c.to), cc: text(c.cc), subject: text(c.subject), body: text(c.body, 5000) }) },
  reply: { type: 'gmail.reply', dry: c => ({ messageId: text(c.messageId, 100), replyAll: c.replyAll === true, body: text(c.body, 5000) }) },
  get: { type: 'gmail.get' },
  search: { type: 'gmail.search' },
  mark_read: { type: 'gmail.mark_read', dry: c => ({ messageId: text(c.messageId, 100), state: c.state === 'unread' ? 'unread' : 'read' }) },
  add: { type: 'gmail.label', config: c => ({ add: c.labels, remove: [] }), dry: c => ({ messageId: text(c.messageId, 100), add: c.labels ?? [] }) },
  remove: { type: 'gmail.label', config: c => ({ add: [], remove: c.labels }), dry: c => ({ messageId: text(c.messageId, 100), remove: c.labels ?? [] }) },
})

export const googleCalendar = serviceNode(CALENDAR_EXECUTORS, {
  create: { type: 'calendar.create', dry: c => ({ calendar: text(c.calendarId, 200) || 'primary', title: text(c.title), start: text(c.start, 40), end: text(c.end, 40), attendees: text(c.attendees, 500) }) },
  get: { type: 'calendar.get' },
  update: { type: 'calendar.update', dry: c => ({ calendar: text(c.calendarId, 200) || 'primary', eventId: text(c.eventId, 200), title: text(c.title), start: text(c.start, 40), end: text(c.end, 40) }) },
  delete: { type: 'calendar.cancel', dry: c => ({ calendar: text(c.calendarId, 200) || 'primary', eventId: text(c.eventId, 200) }) },
  list: { type: 'calendar.list' },
  find_slots: { type: 'calendar.find_slots' },
})

const SHEET_ID = /^[A-Za-z0-9_-]{8,100}$/
const MAX_CELLS = 100
const rangeOf = (sheet: string): string => (/^[A-Za-z0-9_]+$/.test(sheet) ? sheet : `'${sheet.replace(/'/g, "''")}'`)

// Append one row through a Google connection: values:append, the row's cells typed as sheets.append does (cellOf).
export const googleSheets: NodeExecutor = {
  async execute(ctx) {
    if (String(ctx.config.operation ?? 'append_row') !== 'append_row') return { kind: 'fail', error: 'unknown_operation' }
    // A service-account key is the older sheets.append, unchanged (it resolves {{secrets.*}} itself).
    if (ctx.config.auth === 'service_account') {
      if (isDry(ctx)) return dryWrite(ctx, 'append_row', { spreadsheetId: text(ctx.config.spreadsheetId, 200), sheet: text(ctx.config.sheet, 200) || 'Sheet1' })
      // The key is a platform secret named in the node; it is read here, so no {{secrets.*}} token sits in the config.
      const name = text(ctx.config.credentialsSecret, 100)
      const key = name ? resolveSecrets([name])[name] : undefined
      if (!key) return { kind: 'next', port: 'error', output: { ok: false, error: name ? `missing_secret:${name}` : 'credentials_required' } }
      return sheetsAppend.execute({ ...ctx, config: { ...ctx.config, credentials: key } })
    }
    const secrets: string[] = []
    try {
      const id = text(ctx.config.spreadsheetId, 200).trim()
      if (!id) throw new ConnectorRefused('spreadsheet_id_required', 'Spreadsheet ID is required')
      if (!SHEET_ID.test(id)) throw new ConnectorRefused('bad_spreadsheet_id', 'That is not a spreadsheet ID (the long part of its URL)')
      const raw = ctx.config.values
      const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.values(raw as Record<string, unknown>) : []
      if (!row.length) throw new ConnectorRefused('values_required', 'Add at least one column to append')
      if (row.length > MAX_CELLS) throw new ConnectorRefused('too_many_values', `At most ${MAX_CELLS} columns`)
      const sheet = text(ctx.config.sheet, 200).trim() || 'Sheet1'
      if (sheet.length > 100) throw new ConnectorRefused('bad_sheet', 'The sheet name is too long')
      if (isDry(ctx)) return dryWrite(ctx, 'append_row', { spreadsheetId: id, sheet, row: row.map(v => text(v, 200)) })
      const g = await googleSession(ctx.config.connectionId, [SCOPES.sheets], { now: ctx.now, signal: ctx.signal, secrets })
      await g.call('POST', `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(rangeOf(sheet))}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, { values: [row.map(cellOf)] })
      return { kind: 'next', port: 'ok', output: { ok: true, status: g.status } }
    } catch (e) {
      // This node's failure exit is "error", as sheets.append had it.
      const { result } = failureOf(e, secrets)
      return result.kind === 'next' ? { ...result, port: 'error' } : result
    }
  },
}
