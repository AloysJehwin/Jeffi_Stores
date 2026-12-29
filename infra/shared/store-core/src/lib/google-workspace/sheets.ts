import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { showsWhole, xlsxNumFmt, xlsxValue, type CellFormat } from '@/lib/export/format'
import { cellsOf } from '@/lib/export/region'
import { headerLines, makeTotals, totalsLabelKey, truncationNote, type ExportDocument } from '@/lib/export/render/common'
import type { ColumnType } from '@/lib/export/types'
import { gjson, jsonInit } from './client'
import { workspaceToken } from './connection'
import { WorkspaceError } from './errors'
import { sheetUrl, type SheetLink } from './sheet-types'

// A list export written to a Google Sheet this app creates (drive.file), and rewritten by "Refresh sheet".
// Values are sent RAW, so nothing in them is ever run as a formula.

const API = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const CHUNK = 5000
const MAX_CELL = 49_000
const GONE = 'That sheet is gone or this Google account cannot open it. Export to a new sheet.'

type Cell = string | number

interface Tab {
  title: string
  rows: Cell[][]
  width: number
  /** 1-based row of the column headings; rows down to it stay frozen. */
  headRow: number
  formats: { column: number; type: string; pattern: string }[]
}

export async function sheetLink(exportKey: string): Promise<SheetLink | null> {
  const row = await queryOne<{ spreadsheet_id: string; title: string; row_count: number; refreshed_at: Date | string }>(
    `SELECT spreadsheet_id, title, row_count, refreshed_at FROM google_sheet_exports WHERE export_key = $1`,
    [exportKey]
  )
  if (!row) return null
  return {
    spreadsheetId: row.spreadsheet_id,
    title: row.title,
    url: sheetUrl(row.spreadsheet_id),
    rowCount: row.row_count,
    refreshedAt: new Date(row.refreshed_at).toISOString(),
  }
}

/** Dates become Sheets serial numbers (the store's wall clock), so the column sorts and filters as dates. */
function cell(v: unknown, type: ColumnType | undefined, cells: CellFormat): Cell {
  const x = xlsxValue(v, type, cells)
  if (x == null) return ''
  if (x instanceof Date) return x.getTime() / 86_400_000 + 25_569
  return typeof x === 'string' ? x.slice(0, MAX_CELL) : x
}

const numberType = (t: ColumnType) => (t === 'date' ? 'DATE' : t === 'datetime' ? 'DATE_TIME' : 'NUMBER')

function tabName(title: string, used: Set<string>): string {
  const base = title.replace(/[\\/*?:[\]]/g, ' ').trim().slice(0, 90) || 'Sheet'
  let name = base
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`
  used.add(name.toLowerCase())
  return name
}

async function tabsOf(doc: ExportDocument): Promise<Tab[]> {
  const used = new Set<string>()
  const lines = headerLines(doc)
  const cells = cellsOf(doc.region)
  const tabs: Tab[] = []
  for (const [i, s] of doc.sections.entries()) {
    const rows: Cell[][] = lines.map(l => [l.label, l.value])
    if (lines.length) rows.push([])
    rows.push(s.columns.map(c => c.label))
    const headRow = rows.length
    const totals = makeTotals(doc, s)
    for await (const batch of s.rows) {
      for (const r of batch) {
        totals.add(r)
        rows.push(s.columns.map(c => cell(r[c.key], c.type, cells)))
      }
    }
    const t = totals.result()
    if (t) {
      const labelKey = totalsLabelKey(s.columns, t)
      rows.push(s.columns.map(c => (c.key === labelKey ? 'Total' : cell(t[c.key], c.type, cells))))
    }
    if (doc.branding.summary && s.summary?.length) {
      rows.push([])
      for (const m of s.summary) rows.push([m.label, cell(m.value, m.type, cells)])
    }
    const note = truncationNote(doc)
    if (note && i === doc.sections.length - 1) rows.push([], [note])
    tabs.push({
      title: tabName(s.title || doc.title, used),
      rows,
      width: Math.max(2, s.columns.length),
      headRow,
      formats: s.columns.flatMap((c, column) => {
        // One format per column here: two decimals throughout once a number has some.
        const whole = rows.slice(headRow).map(r => r[column]).every(v => typeof v !== 'number' || showsWhole(v))
        const pattern = xlsxNumFmt(c.type, cells, whole ? 0 : undefined)?.replace('.##', '.00')
        return pattern ? [{ column, type: numberType(c.type!), pattern }] : []
      }),
    })
  }
  return tabs
}

const grid = (t: Tab) => ({ rowCount: Math.max(t.rows.length, t.headRow + 1), columnCount: t.width, frozenRowCount: t.headRow })

const batchUpdate = (token: string, id: string, requests: unknown[]) =>
  requests.length ? gjson(token, `${API}/${id}:batchUpdate`, jsonInit('POST', { requests })) : Promise.resolve(null)

/** Throws unless the linked sheet still exists, outside the bin, for this account. */
async function existingTabs(token: string, id: string) {
  try {
    const file = await gjson<{ trashed?: boolean }>(token, `${DRIVE}/${encodeURIComponent(id)}?fields=trashed&supportsAllDrives=true`)
    if (file.trashed) throw new WorkspaceError('not_found', GONE)
    const found = await gjson<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(token, `${API}/${encodeURIComponent(id)}?fields=sheets.properties(sheetId,title)`)
    return (found.sheets ?? []).map(s => s.properties)
  } catch (err) {
    if (err instanceof WorkspaceError && err.code === 'not_found') throw new WorkspaceError('not_found', GONE)
    throw err
  }
}

/** Empty and resize our tabs, adding any that are missing; tabs the owner added are left alone. */
async function prepare(token: string, id: string, tabs: Tab[], found: { sheetId: number; title: string }[]): Promise<number[]> {
  let next = Math.max(0, ...found.map(s => s.sheetId)) + 1
  const requests: unknown[] = []
  const ids = tabs.map(t => {
    const old = found.find(s => s.title === t.title)
    if (!old) {
      requests.push({ addSheet: { properties: { sheetId: next, title: t.title, gridProperties: grid(t) } } })
      return next++
    }
    requests.push(
      { updateSheetProperties: { properties: { sheetId: old.sheetId, gridProperties: grid(t) }, fields: 'gridProperties(rowCount,columnCount,frozenRowCount)' } },
      { updateCells: { range: { sheetId: old.sheetId }, fields: 'userEnteredValue,userEnteredFormat' } }
    )
    return old.sheetId
  })
  await batchUpdate(token, id, requests)
  return ids
}

function formatting(t: Tab, sheetId: number): unknown[] {
  return [
    {
      repeatCell: {
        range: { sheetId, startRowIndex: t.headRow - 1, endRowIndex: t.headRow },
        cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.89, green: 0.91, blue: 0.94 } } },
        fields: 'userEnteredFormat(textFormat,backgroundColor)',
      },
    },
    ...(t.rows.length > t.headRow
      ? t.formats.map(f => ({
          repeatCell: {
            range: { sheetId, startRowIndex: t.headRow, endRowIndex: t.rows.length, startColumnIndex: f.column, endColumnIndex: f.column + 1 },
            cell: { userEnteredFormat: { numberFormat: { type: f.type, pattern: f.pattern } } },
            fields: 'userEnteredFormat.numberFormat',
          },
        }))
      : []),
    { autoResizeDimensions: { dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: t.width } } },
  ]
}

export async function exportToSheet(input: {
  exportKey: string
  mode: 'new' | 'refresh'
  adminId: string
  build: () => Promise<{ doc: ExportDocument; rows: () => number }>
}): Promise<SheetLink> {
  const token = await workspaceToken('base')
  const linked = input.mode === 'refresh' ? await sheetLink(input.exportKey) : null
  if (input.mode === 'refresh' && !linked) throw new WorkspaceError('invalid', 'There is no sheet to refresh yet. Export to a new one.')
  const found = linked ? await existingTabs(token, linked.spreadsheetId) : []

  const { doc, rows } = await input.build()
  const tabs = await tabsOf(doc)
  if (!tabs.length) throw new WorkspaceError('invalid', 'Nothing to export')

  let id: string
  let title: string
  let sheetIds: number[]
  if (linked) {
    id = linked.spreadsheetId
    title = linked.title
    sheetIds = await prepare(token, id, tabs, found)
  } else {
    title = (doc.brand?.name ? `${doc.brand.name}: ${doc.title}` : doc.title).slice(0, 200)
    const created = await gjson<{ spreadsheetId: string }>(
      token,
      API,
      jsonInit('POST', { properties: { title }, sheets: tabs.map((t, sheetId) => ({ properties: { sheetId, title: t.title, gridProperties: grid(t) } })) })
    )
    id = created.spreadsheetId
    sheetIds = tabs.map((_, i) => i)
  }

  for (const t of tabs) {
    const name = `'${t.title.replace(/'/g, "''")}'`
    for (let start = 0; start < t.rows.length; start += CHUNK) {
      await gjson(
        token,
        `${API}/${id}/values:batchUpdate`,
        jsonInit('POST', { valueInputOption: 'RAW', data: [{ range: `${name}!A${start + 1}`, values: t.rows.slice(start, start + CHUNK) }] })
      )
    }
  }
  await batchUpdate(token, id, tabs.flatMap((t, i) => formatting(t, sheetIds[i])))

  const count = rows()
  await query(
    `INSERT INTO google_sheet_exports (export_key, spreadsheet_id, title, row_count, refreshed_by_admin_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (export_key) DO UPDATE SET
       spreadsheet_id = EXCLUDED.spreadsheet_id, title = EXCLUDED.title, row_count = EXCLUDED.row_count,
       refreshed_by_admin_id = EXCLUDED.refreshed_by_admin_id, refreshed_at = now()`,
    [input.exportKey, id, title, count, input.adminId]
  )
  return { spreadsheetId: id, title, url: sheetUrl(id), rowCount: count, refreshedAt: new Date().toISOString() }
}
