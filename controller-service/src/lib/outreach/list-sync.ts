import * as XLSX from 'xlsx'
import { checkImportFile } from '@/lib/import/file-check'
import { FLAGSHIP_TENANT_ID } from '@/lib/payments/wallet'
import { IntegrationNotConnectedError, resolveGoogleSheetsAccess, type GoogleSheetsAccess } from '@/lib/integrations/resolve'
import { columnLetter, createSheetFromWorkbook, listSheetTitles, readSheetValues, wholeSheetRange, writeSheetValuesBatch } from '@/lib/shared/google-sheets'
import { describeGoogleFailure, extractSpreadsheetId } from '@/lib/import/google-sync'
import { importJobs, importJobRows, MAX_JOB_ROWS } from './agent/jobs-import'
import { coerceInputs } from './agent/skill/inputs'
import { outreachPool } from './db'
import { recordEvent } from './events'
import { columnKey, importRows, ImportError, MAX_ROWS, validateRow, type ImportSummary } from './import'
import { unlessSaid } from './lead-facts'
import { agentListSpec, missingRequired, resolveMapping, STATUS_COLUMNS, templateXlsx, type AgentListSpec } from './list-schema'
import { acquireSyncLock, getList, markSynced, recordSync, releaseSyncLock, syncAsImportSummary, type SyncDetail, type SyncSummary } from './lists'
import { normalizePhone } from './phone'
import { suppressedAmong } from './suppress'
import { LANGUAGES, type OutreachList, type OutreachLanguage } from './types'

type Actor = { id: string | null; label: string }
const cell = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim())
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_DETAILS = 200
const TEMPLATE_TAB = 'List'

// ---- tables (a file's first sheet, or a Google Sheet tab) ----

export interface TableRow {
  /** 1-based row number in the file or sheet. */
  row: number
  cells: string[]
  /** keyed by columnKey(header) */
  values: Record<string, string>
}
export interface Table {
  headers: string[]
  rows: TableRow[]
}

/** The first row is the header row (original text kept); fully blank rows are dropped. */
export function matrixToTable(matrix: unknown[][]): Table {
  const headers = (matrix[0] ?? []).map(cell)
  while (headers.length && !headers[headers.length - 1]) headers.pop()
  const rows: TableRow[] = []
  for (let i = 1; i < matrix.length; i++) {
    const cells = (matrix[i] ?? []).map(cell)
    if (!cells.some(c => c !== '')) continue
    const values: Record<string, string> = {}
    headers.forEach((h, j) => {
      if (h) values[columnKey(h)] = cells[j] ?? ''
    })
    rows.push({ row: i + 1, cells, values })
  }
  return { headers, rows }
}

export function fileToTable(buf: Buffer, name: string): Table {
  const bad = checkImportFile(name, buf)
  if (bad) throw new ImportError(bad.error, bad.status)
  let wb: XLSX.WorkBook
  try {
    wb = XLSX.read(buf, { type: 'buffer' })
  } catch {
    throw new ImportError('Could not read the file. Is it a valid .xlsx or .csv?')
  }
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) throw new ImportError('The workbook has no sheets.')
  const t = matrixToTable(XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, defval: '', raw: false }))
  if (!t.headers.length) throw new ImportError('The file is empty. The first row must be the header row.')
  return t
}

const rowLimit = (spec: AgentListSpec) => (spec.mode === 'jobs' ? MAX_JOB_ROWS : MAX_ROWS)

function checkSize(spec: AgentListSpec, t: Table) {
  if (t.rows.length > rowLimit(spec)) throw new ImportError(`Too many rows (${t.rows.length}). Import at most ${rowLimit(spec)} at a time.`)
}

/** One row as { field: text } through the mapping. Contacts mode keeps the unmapped columns too, so they land in `extra`. */
function fieldValues(spec: AgentListSpec, mapping: Record<string, string>, t: Table, r: TableRow): Record<string, string> {
  const v: Record<string, string> = {}
  for (const f of spec.fields) v[f.name] = mapping[f.name] ? r.values[columnKey(mapping[f.name])] ?? '' : ''
  if (spec.mode === 'contacts') {
    const used = new Set(Object.values(mapping).map(columnKey))
    for (const h of t.headers) {
      const k = columnKey(h)
      if (!k || used.has(k) || k.startsWith('jeffi_') || k in v) continue
      if (r.values[k]) v[k] = r.values[k]
    }
  }
  return v
}

// ---- preview ----

export interface PreviewRow {
  row: number
  values: Record<string, string>
  errors: string[]
}
export interface Preview {
  headers: string[]
  mapping: Record<string, string>
  missing: string[]
  total: number
  valid: number
  invalid: number
  /** Valid rows whose number repeats an earlier row. */
  duplicates: number
  /** Valid contacts already in the program (they are updated, not re-created). */
  existing: number
  rows: PreviewRow[]
  errors: { row: number; reason: string }[]
}

/** Checks every row against the agent's fields without writing anything. */
export async function previewTable(spec: AgentListSpec, t: Table, given?: Record<string, string> | null): Promise<Preview> {
  checkSize(spec, t)
  const mapping = resolveMapping(spec.fields, t.headers, given)
  const missing = missingRequired(spec.fields, mapping)
  const out: Preview = { headers: t.headers, mapping, missing, total: t.rows.length, valid: 0, invalid: 0, duplicates: 0, existing: 0, rows: [], errors: [] }
  if (missing.length) return out
  const rows = t.rows.map(r => ({ r, v: fieldValues(spec, mapping, t, r) }))
  const phones = rows.map(x => normalizePhone(x.v[spec.phoneField])).filter((p): p is string => !!p)
  const suppressed = await suppressedAmong(phones)
  const seen = new Set<string>()
  let existing = new Set<string>()
  if (spec.mode === 'contacts' && phones.length) {
    const e = await outreachPool().query(`SELECT phone FROM outreach_contacts WHERE program = $1 AND phone = ANY($2::text[])`, [spec.program, phones])
    existing = new Set(e.rows.map(x => x.phone as string))
  }
  for (const { r, v } of rows) {
    let errors: string[] = []
    const phone = normalizePhone(v[spec.phoneField])
    if (spec.mode === 'contacts') {
      const res = validateRow(r.row, v, suppressed)
      if (!res.ok) errors = [res.rejection.reason]
    } else {
      errors = coerceInputs(spec.inputs ?? {}, v).errors
      if (!errors.length && phone && suppressed.has(phone)) errors = ['This number is on the suppression list']
    }
    if (!errors.length && phone) {
      if (seen.has(phone)) {
        errors = ['Duplicate of an earlier row in this file']
        out.duplicates++
      } else {
        seen.add(phone)
        if (existing.has(phone)) out.existing++
      }
    }
    if (errors.length) {
      out.invalid++
      if (out.errors.length < MAX_DETAILS) out.errors.push({ row: r.row, reason: errors[0] })
    } else out.valid++
    if (out.rows.length < 20 || (errors.length && out.rows.filter(x => x.errors.length).length < 20)) out.rows.push({ row: r.row, values: v, errors })
  }
  out.rows.sort((a, b) => a.row - b.row)
  return out
}

export async function previewFile(skillId: string | null, buf: Buffer, fileName: string, mapping?: Record<string, string> | null): Promise<{ spec: AgentListSpec; preview: Preview }> {
  const spec = await agentListSpec(skillId)
  return { spec, preview: await previewTable(spec, fileToTable(buf, fileName), mapping) }
}

// ---- upload ----

async function insertAgentList(spec: AgentListSpec, o: { name: string; source: 'upload' | 'google_sheet'; spreadsheetId?: string | null; sheetTitle?: string | null; mapping: Record<string, string>; createdBy: string | null }): Promise<OutreachList> {
  const r = await outreachPool().query(
    `INSERT INTO outreach_lists (program, name, source, spreadsheet_id, sheet_title, skill_id, mode, mapping, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) RETURNING *`,
    [spec.program, o.name, o.source, o.spreadsheetId ?? null, o.sheetTitle ?? null, spec.skillId, spec.mode, JSON.stringify(o.mapping), o.createdBy]
  )
  return r.rows[0]
}

/** An agent's list from a CSV/XLSX: only the valid rows are imported (contacts upserted, or jobs created under the agent). */
export async function importMappedUpload(opts: { skillId: string | null; name: string; fileName: string; buf: Buffer; mapping?: Record<string, string> | null; actor: Actor }): Promise<{ list: OutreachList; summary: ImportSummary }> {
  const spec = await agentListSpec(opts.skillId)
  const t = fileToTable(opts.buf, opts.fileName)
  checkSize(spec, t)
  const mapping = resolveMapping(spec.fields, t.headers, opts.mapping)
  const missing = missingRequired(spec.fields, mapping)
  if (missing.length) throw new ImportError(`Map a column to the required field${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`)
  const list = await insertAgentList(spec, { name: opts.name, source: 'upload', mapping, createdBy: opts.actor.id })
  let summary: ImportSummary
  if (spec.mode === 'contacts') {
    summary = await importRows(list.id, spec.program, t.rows.map(r => ({ row: r.row, values: fieldValues(spec, mapping, t, r) })), opts.actor.label)
  } else {
    const res = await importJobs({ skillId: spec.skillId!, fileName: opts.fileName, buf: opts.buf, mapping, listId: list.id, actor: opts.actor })
    summary = { total: t.rows.length, inserted: res.created, updated: 0, rejected: res.failed.length, duplicates: res.duplicates, rejections: res.failed.map(f => ({ row: f.row, reason: f.errors.join('; ') })) }
    await markSynced(list.id, res.created)
    await recordEvent(null, 'list_imported', { actor: opts.actor.label, data: { listId: list.id, program: spec.program, total: summary.total, inserted: summary.inserted, updated: 0, rejected: summary.rejected } })
  }
  const sync: SyncSummary = { new: summary.inserted, updated: summary.updated, skipped: summary.duplicates ?? 0, errors: summary.rejected, total: summary.total, writeback: 'skipped', at: new Date().toISOString(), details: [] }
  await recordSync(list.id, sync)
  return { list: (await getList(list.id)) ?? list, summary }
}

// ---- Google Sheets ----

export interface SheetConnection {
  connected: boolean
  kind: 'service_account' | 'oauth' | null
  serviceAccountEmail: string | null
  /** True when we can create the template sheet ourselves (OAuth). */
  canCreate: boolean
  error?: string
}

async function sheetsAccess(): Promise<GoogleSheetsAccess> {
  try {
    return await resolveGoogleSheetsAccess(FLAGSHIP_TENANT_ID)
  } catch (e) {
    if (e instanceof IntegrationNotConnectedError) throw new ImportError('Google Sheets is not connected for the platform. Connect it in Integrations first.', 409)
    const f = describeGoogleFailure(e, 'connect to Google')
    throw new ImportError(f.error, f.status)
  }
}

export async function sheetConnection(): Promise<SheetConnection> {
  try {
    const a = await sheetsAccess()
    return { connected: true, kind: a.kind, serviceAccountEmail: a.serviceAccountEmail, canCreate: a.kind === 'oauth' }
  } catch (e) {
    return { connected: false, kind: null, serviceAccountEmail: null, canCreate: false, error: e instanceof Error ? e.message : 'Not connected' }
  }
}

function sheetError(e: unknown, a: GoogleSheetsAccess, what: string): ImportError {
  const f = describeGoogleFailure(e, what)
  const share = a.serviceAccountEmail && (f.code === 'no_access' || f.code === 'not_found' || f.code === 'unknown') ? ` Share the sheet with ${a.serviceAccountEmail} as Editor.` : ''
  return new ImportError(`${f.error}${share}`, f.status)
}

const tabRange = (title: string, a1: string) => `'${title.replace(/'/g, "''")}'!${a1}`

async function readTab(sid: string, requestedTitle: string | null, a: GoogleSheetsAccess): Promise<{ title: string; matrix: string[][] }> {
  try {
    const title = requestedTitle || (await listSheetTitles(sid, a.accessToken))[0]
    if (!title) throw new Error('The spreadsheet has no tabs')
    return { title, matrix: await readSheetValues(sid, wholeSheetRange(title), a.accessToken) }
  } catch (e) {
    throw sheetError(e, a, 'read the Google Sheet')
  }
}

/** The header cells as they will be: existing text kept, our status columns appended where missing. */
function planHeaders(matrix: string[][]): { headers: string[]; idx: Record<string, number>; added: string[] } {
  const headers = (matrix[0] ?? []).map(cell)
  while (headers.length && !headers[headers.length - 1]) headers.pop()
  const idx: Record<string, number> = {}
  const added: string[] = []
  for (const col of STATUS_COLUMNS) {
    const at = headers.findIndex(h => columnKey(h) === col)
    if (at >= 0) idx[col] = at
    else {
      idx[col] = headers.length
      headers.push(col)
      added.push(col)
    }
  }
  return { headers, idx, added }
}

async function writeHeaders(sid: string, title: string, plan: ReturnType<typeof planHeaders>, a: GoogleSheetsAccess, all = false): Promise<void> {
  const cols = all ? [...STATUS_COLUMNS] : plan.added
  await writeSheetValuesBatch(sid, cols.map(c => ({ range: tabRange(title, `${columnLetter(plan.idx[c])}1`), values: [[c]] })), a.accessToken)
}

function writeAccessError(e: unknown, a: GoogleSheetsAccess): ImportError {
  const f = describeGoogleFailure(e, 'write to the Google Sheet')
  const how = a.serviceAccountEmail ? `Share the sheet with ${a.serviceAccountEmail} as Editor.` : 'The connected Google account has no edit access to this sheet. Use "Create a template sheet" instead, or reconnect Google with edit permission.'
  return new ImportError(`Could not write the status columns. ${f.code === 'reauth' ? f.error : how}`, 409)
}

export interface SheetCheck {
  spreadsheetId: string
  title: string
  tabs: string[]
  headers: string[]
  mapping: Record<string, string>
  missing: string[]
  serviceAccountEmail: string | null
}

/** Reads the sheet to check access and returns its headers with the auto-matched mapping. Writes nothing. */
export async function checkSheet(skillId: string | null, sheetUrl: string, sheetTitle?: string | null, given?: Record<string, string> | null): Promise<SheetCheck> {
  const sid = extractSpreadsheetId(sheetUrl)
  if (!sid) throw new ImportError('That does not look like a Google Sheets link or id.')
  const spec = await agentListSpec(skillId)
  const a = await sheetsAccess()
  const { title, matrix } = await readTab(sid, sheetTitle?.trim() || null, a)
  const headers = matrixToTable(matrix).headers
  let tabs: string[] = [title]
  try {
    tabs = await listSheetTitles(sid, a.accessToken)
  } catch {
    /* the read worked; the tab list is a nicety */
  }
  const mapping = resolveMapping(spec.fields, headers.filter(h => !columnKey(h).startsWith('jeffi_')), given)
  return { spreadsheetId: sid, title, tabs, headers, mapping, missing: missingRequired(spec.fields, mapping), serviceAccountEmail: a.serviceAccountEmail }
}

export async function previewSheet(skillId: string | null, sheetUrl: string, sheetTitle?: string | null, mapping?: Record<string, string> | null): Promise<{ spec: AgentListSpec; preview: Preview; check: SheetCheck }> {
  const sid = extractSpreadsheetId(sheetUrl)
  if (!sid) throw new ImportError('That does not look like a Google Sheets link or id.')
  const spec = await agentListSpec(skillId)
  const a = await sheetsAccess()
  const { title, matrix } = await readTab(sid, sheetTitle?.trim() || null, a)
  const t = matrixToTable(matrix)
  // Our own columns are never fields.
  const own = new Set<string>(STATUS_COLUMNS)
  const clean: Table = { headers: t.headers.filter(h => !own.has(columnKey(h))), rows: t.rows }
  const preview = await previewTable(spec, clean, mapping)
  return { spec, preview, check: { spreadsheetId: sid, title, tabs: [title], headers: t.headers, mapping: preview.mapping, missing: preview.missing, serviceAccountEmail: a.serviceAccountEmail } }
}

/**
 * An agent's list on a Google Sheet, first synced now. `createTemplate` makes a new sheet in the connected Google account
 * (OAuth only: a service account cannot create sheets the team can open); otherwise `sheetUrl` is a sheet the team shared.
 * The status columns are added when missing, which also proves we can write to the sheet.
 */
export async function connectSheetList(opts: { skillId: string | null; name: string; sheetUrl?: string | null; sheetTitle?: string | null; createTemplate?: boolean; mapping?: Record<string, string> | null; actor: Actor }): Promise<{ list: OutreachList; summary: ImportSummary; sync: SyncSummary; sheetUrl: string }> {
  const spec = await agentListSpec(opts.skillId)
  const a = await sheetsAccess()
  let sid: string
  let title: string | null = opts.sheetTitle?.trim() || null
  if (opts.createTemplate) {
    if (a.kind !== 'oauth') {
      throw new ImportError(
        `The platform's Google connection is a service account, which cannot create sheets you can open. Create a sheet yourself, share it with ${a.serviceAccountEmail ?? 'the service account'} as Editor, then paste its link. The template download has the headers.`,
        409
      )
    }
    try {
      sid = await createSheetFromWorkbook(`${opts.name} (${spec.title})`, templateXlsx(spec, true, TEMPLATE_TAB, false), a.accessToken)
    } catch (e) {
      throw sheetError(e, a, 'create the Google Sheet')
    }
    title = TEMPLATE_TAB
  } else {
    sid = extractSpreadsheetId(opts.sheetUrl ?? '')
    if (!sid) throw new ImportError('That does not look like a Google Sheets link or id.')
  }
  const { title: tab, matrix } = await readTab(sid, title, a)
  const plan = planHeaders(matrix.length ? matrix : [[]])
  if (!matrix.length || !matrix[0]?.some(c => cell(c))) {
    if (!opts.createTemplate) throw new ImportError('The sheet is empty. Add a header row first (the template download has it).')
  }
  try {
    await writeHeaders(sid, tab, plan, a, true)
  } catch (e) {
    throw writeAccessError(e, a)
  }
  const headers = plan.headers.filter(h => !(STATUS_COLUMNS as readonly string[]).includes(columnKey(h)))
  const mapping = resolveMapping(spec.fields, headers, opts.mapping)
  const missing = missingRequired(spec.fields, mapping)
  if (missing.length) throw new ImportError(`Map a column to the required field${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`)
  const list = await insertAgentList(spec, { name: opts.name, source: 'google_sheet', spreadsheetId: sid, sheetTitle: tab, mapping, createdBy: opts.actor.id })
  if (!(await acquireSyncLock(list.id))) throw new ImportError('A sync of this list is already running.', 409)
  try {
    const sync = await syncMappedSheet(list, opts.actor)
    return { list: (await getList(list.id)) ?? list, summary: syncAsImportSummary(sync), sync, sheetUrl: `https://docs.google.com/spreadsheets/d/${sid}` }
  } finally {
    await releaseSyncLock(list.id)
  }
}

// ---- incremental sync ----

interface SheetRow {
  row: number
  cells: string[]
  id: string
  v: Record<string, string>
  t: TableRow
}

interface Note {
  id?: string
  status?: string
  outcome?: string
}

const LANG = new Set<string>(LANGUAGES)

/** Descriptive fields only; status, attempts and schedule are never touched. Returns true when something changed. */
async function updateContactDetails(id: string, v: Record<string, string>): Promise<boolean> {
  const extra: Record<string, string> = {}
  for (const [k, val] of Object.entries(v)) if (val && !KNOWN_CONTACT.has(k)) extra[k] = val
  if (v.notes) extra.notes = v.notes
  if (v.google_maps_url) extra.google_maps_url = v.google_maps_url
  const lang = (v.language ?? '').toLowerCase()
  const p = [id, v.business_name || null, v.owner_name || null, v.category || null, v.city || null, v.address || null, LANG.has(lang) ? lang : null, JSON.stringify(extra)]
  // The sheet refreshes everything a person has not said since.
  const sets = ([['business_name', 'businessName'], ['owner_name', 'ownerName'], ['category', 'whatTheyDo'], ['city', 'city'], ['address', 'address'], ['language', 'language']] as const).map(
    ([column, key], i) => [column, unlessSaid('outreach_contacts', column, key, `COALESCE($${i + 2}::text, ${column})`)]
  )
  const r = await outreachPool().query(
    `UPDATE outreach_contacts SET ${sets.map(([column, to]) => `${column} = ${to}`).join(', ')}, extra = extra || $8::jsonb, updated_at = now()
     WHERE id = $1 AND (${sets.map(([column, to]) => `${column} IS DISTINCT FROM ${to}`).join(' OR ')} OR NOT (extra @> $8::jsonb))`,
    p
  )
  return (r.rowCount ?? 0) > 0
}
const KNOWN_CONTACT = new Set(['business_name', 'phone', 'source', 'owner_name', 'category', 'city', 'address', 'language', 'dnd_status', 'notes', 'google_maps_url', 'website'])

const REF_TYPES = new Set(['order_ref', 'checkout_ref', 'product_ref', 'customer_ref'])

/** A known job: its inputs are refreshed except the number it reaches and its references; status, attempts and schedule stay. */
async function updateJobDetails(spec: AgentListSpec, job: { id: string; contact_id: string; inputs: Record<string, unknown> }, v: Record<string, string>): Promise<{ changed: boolean; errors: string[] }> {
  const { inputs, errors } = coerceInputs(spec.inputs ?? {}, v)
  if (errors.length) return { changed: false, errors }
  const next: Record<string, unknown> = { ...job.inputs }
  for (const [k, val] of Object.entries(inputs)) {
    const s = spec.inputs?.[k]
    if (k === spec.phoneField || (s && REF_TYPES.has(s.type))) continue
    next[k] = val
  }
  const pool = outreachPool()
  let changed = ((await pool.query(`UPDATE outreach_jobs SET inputs = $2::jsonb, updated_at = now() WHERE id = $1 AND inputs IS DISTINCT FROM $2::jsonb`, [job.id, JSON.stringify(next)])).rowCount ?? 0) > 0
  const entries = Object.entries(spec.inputs ?? {})
  const nameKey = entries.find(([, s]) => s.role === 'name')?.[0]
  const langKey = entries.find(([, s]) => s.role === 'language')?.[0]
  const name = nameKey ? (inputs[nameKey] as string | undefined) ?? null : null
  const lang = langKey ? (inputs[langKey] as string | undefined) ?? null : null
  if (name || lang) {
    const owner = unlessSaid('outreach_contacts', 'owner_name', 'ownerName', 'COALESCE($2::text, owner_name)')
    const speaks = unlessSaid('outreach_contacts', 'language', 'language', 'COALESCE($3::text, language)')
    const r = await pool.query(
      `UPDATE outreach_contacts SET owner_name = ${owner}, language = ${speaks}, updated_at = now()
        WHERE id = $1 AND (owner_name IS DISTINCT FROM ${owner} OR language IS DISTINCT FROM ${speaks})`,
      [job.contact_id, name, lang]
    )
    changed = changed || (r.rowCount ?? 0) > 0
  }
  return { changed, errors: [] }
}

/**
 * Reads the list's Sheet and brings it in line, row by row, keyed on jeffi_id:
 * - a row with a jeffi_id we know only has its details refreshed (status, attempts and schedule are never touched);
 * - a row without one is validated and queued, then given its jeffi_id (a duplicate number, or a number this list already holds, is never re-created);
 * - rows deleted from the sheet are left alone.
 * Status columns are then written back in one batch. The caller holds the list's sync lock.
 */
export async function syncMappedSheet(list: OutreachList, actor: Actor): Promise<SyncSummary> {
  if (!list.spreadsheet_id) throw new ImportError('Only Google Sheet lists can be synced', 400)
  const spec = await agentListSpec(list.skill_id)
  if (list.mode && list.mode !== spec.mode) throw new ImportError(`This list was set up for ${list.mode}, but the agent now takes ${spec.mode}. Create a new list.`, 409)
  const a = await sheetsAccess()
  const sid = list.spreadsheet_id
  const { title, matrix } = await readTab(sid, list.sheet_title || null, a)
  if (!matrix.length || !matrix[0]?.some(c => cell(c))) throw new ImportError('The sheet is empty. The first row must be the header row.')
  const plan = planHeaders(matrix)
  let writeback = 'ok'
  if (plan.added.length) {
    try {
      await writeHeaders(sid, title, plan, a)
    } catch (e) {
      writeback = writeAccessError(e, a).message
    }
  }

  const userHeaders = plan.headers.filter(h => !(STATUS_COLUMNS as readonly string[]).includes(columnKey(h)))
  const table = matrixToTable(matrix)
  const clean: Table = { headers: userHeaders, rows: table.rows }
  const mapping = resolveMapping(spec.fields, userHeaders, list.mapping)
  const missing = missingRequired(spec.fields, mapping)
  if (missing.length) throw new ImportError(`The sheet has no column for the required field${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`)
  if (table.rows.length > rowLimit(spec)) throw new ImportError(`Too many rows (${table.rows.length}). A list takes at most ${rowLimit(spec)}.`)

  const sheetRows: SheetRow[] = table.rows.map(t => ({ row: t.row, cells: t.cells, id: cell(t.cells[plan.idx.jeffi_id]), v: fieldValues(spec, mapping, clean, t), t }))
  const notes = new Map<number, Note>()
  const recordIds = new Map<number, string>()
  const details: SyncDetail[] = []
  const sum = { new: 0, updated: 0, skipped: 0, errors: 0 }
  const note = (r: SheetRow, status: 'error' | 'duplicate', reason: string, phone?: string) => {
    notes.set(r.row, { status, outcome: reason })
    if (status === 'error') sum.errors++
    else sum.skipped++
    if (details.length < MAX_DETAILS) details.push({ row: r.row, status, reason, ...(phone ? { phone } : {}) })
  }
  const pool = outreachPool()
  const known = sheetRows.filter(r => r.id)
  const fresh = sheetRows.filter(r => !r.id)
  const seenPhones = new Map<string, number>()
  const usedIds = new Set<string>()
  const phoneOf = (r: SheetRow) => normalizePhone(r.v[spec.phoneField])

  // Known rows: refresh details only.
  const ids = [...new Set(known.map(r => r.id).filter(i => UUID.test(i)))]
  const found = new Map<string, any>()
  if (ids.length) {
    const q =
      spec.mode === 'contacts'
        ? await pool.query(`SELECT id, phone FROM outreach_contacts WHERE id = ANY($1::uuid[]) AND program = $2`, [ids, spec.program])
        : await pool.query(`SELECT id, contact_id, inputs FROM outreach_jobs WHERE id = ANY($1::uuid[]) AND skill_id = $2 AND list_id = $3`, [ids, spec.skillId, list.id])
    for (const row of q.rows) found.set(row.id, row)
  }
  const refresh = async (r: SheetRow, rec: any): Promise<boolean> => {
    if (spec.mode === 'contacts') return updateContactDetails(rec.id, r.v)
    const res = await updateJobDetails(spec, rec, r.v)
    if (res.errors.length) {
      note(r, 'error', res.errors[0])
      return false
    }
    return res.changed
  }
  for (const r of known) {
    const rec = found.get(r.id.toLowerCase()) ?? found.get(r.id)
    if (!UUID.test(r.id) || !rec) {
      note(r, 'error', 'Unknown jeffi_id. Clear the cell to import this row as new.')
      continue
    }
    if (usedIds.has(rec.id)) {
      note(r, 'error', 'This jeffi_id is on an earlier row too. Clear it here to import this row as new.')
      continue
    }
    usedIds.add(rec.id)
    const p = phoneOf(r) ?? (spec.mode === 'contacts' ? rec.phone : null)
    if (p) seenPhones.set(p, r.row)
    recordIds.set(r.row, rec.id)
    if (await refresh(r, rec)) sum.updated++
  }

  // Rows without a key: new, a number already held, or a duplicate.
  const phones = fresh.map(phoneOf).filter((p): p is string => !!p)
  if (spec.mode === 'contacts') {
    const suppressed = await suppressedAmong(phones)
    const ex = phones.length ? await pool.query(`SELECT id, phone, list_id FROM outreach_contacts WHERE program = $1 AND phone = ANY($2::text[])`, [spec.program, phones]) : { rows: [] as any[] }
    const existing = new Map<string, any>(ex.rows.map(x => [x.phone, x]))
    for (const r of fresh) {
      const res = validateRow(r.row, r.v, suppressed)
      if (!res.ok) {
        note(r, 'error', res.rejection.reason, res.rejection.phone)
        continue
      }
      const phone = res.contact.phone
      if (seenPhones.has(phone)) {
        note(r, 'duplicate', `Duplicate of row ${seenPhones.get(phone)} in this sheet`, phone)
        continue
      }
      seenPhones.set(phone, r.row)
      const have = existing.get(phone)
      if (have) {
        if (have.list_id === list.id && !usedIds.has(have.id)) {
          usedIds.add(have.id)
          recordIds.set(r.row, have.id)
          sum.skipped++
          if (await updateContactDetails(have.id, r.v)) sum.updated++
        } else note(r, 'duplicate', 'Already in the program', phone)
        continue
      }
      const c = res.contact
      const ins = await pool.query(
        `INSERT INTO outreach_contacts (list_id, program, phone, business_name, owner_name, category, city, address, language, source, extra, dnd_status, status, next_attempt_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'queued',now()) ON CONFLICT (program, phone) DO NOTHING RETURNING id`,
        [list.id, spec.program, c.phone, c.business_name, c.owner_name, c.category, c.city, c.address, c.language, c.source, JSON.stringify(c.extra), c.dnd_status]
      )
      if (ins.rows[0]) {
        sum.new++
        recordIds.set(r.row, ins.rows[0].id)
      } else note(r, 'duplicate', 'Already in the program', phone)
    }
  } else {
    const toCreate: SheetRow[] = []
    for (const r of fresh) {
      const p = phoneOf(r)
      if (p && seenPhones.has(p)) {
        note(r, 'duplicate', `Duplicate of row ${seenPhones.get(p)} in this sheet`, p)
        continue
      }
      if (p) seenPhones.set(p, r.row)
      toCreate.push(r)
    }
    const columns = Object.fromEntries(Object.entries(mapping).map(([f, h]) => [f, columnKey(h)]))
    const res = await importJobRows({ skillId: spec.skillId!, rows: toCreate.map(r => ({ row: r.t.row, values: r.t.values })), columns, source: 'sheet', listId: list.id, actor })
    const byRow = new Map(toCreate.map(r => [r.row, r]))
    for (const x of res) {
      const r = byRow.get(x.row)!
      if (x.errors.length || !x.job) note(r, 'error', x.errors[0] ?? 'Could not create the job')
      else if (x.created) {
        sum.new++
        recordIds.set(r.row, x.job.id)
      } else if (x.job.list_id === list.id && !usedIds.has(x.job.id)) {
        usedIds.add(x.job.id)
        recordIds.set(r.row, x.job.id)
        sum.skipped++
      } else note(r, 'duplicate', 'Already queued for this agent', phoneOf(r) ?? undefined)
    }
  }

  // Status back to the sheet, one batch.
  const rowIds = [...new Set(recordIds.values())]
  const state = new Map<string, { status: string; last: string; outcome: string }>()
  if (rowIds.length) {
    const q =
      spec.mode === 'contacts'
        ? await pool.query(
            `SELECT c.id, c.status, (SELECT max(k.started_at) FROM outreach_calls k WHERE k.contact_id = c.id) AS last_attempt,
                    (SELECT k.outcome FROM outreach_calls k WHERE k.contact_id = c.id AND k.outcome IS NOT NULL ORDER BY k.created_at DESC LIMIT 1) AS outcome
               FROM outreach_contacts c WHERE c.id = ANY($1::uuid[])`,
            [rowIds]
          )
        : await pool.query(
            `SELECT j.id, j.status, j.outcome, (SELECT max(r.started_at) FROM outreach_agent_runs r WHERE r.job_id = j.id) AS last_attempt FROM outreach_jobs j WHERE j.id = ANY($1::uuid[])`,
            [rowIds]
          )
    const iso = (v: unknown) => (v ? (v instanceof Date ? v.toISOString() : String(v)) : '')
    for (const x of q.rows) state.set(x.id, { status: x.status ?? '', last: iso(x.last_attempt), outcome: x.outcome ?? '' })
  }
  const at = new Date().toISOString()
  if (writeback === 'ok') {
    try {
      writeback = await writeBack({ sid, title, plan, a, spec, mapping, before: matrix, recordIds, state, notes, at })
    } catch (e) {
      writeback = writeAccessError(e, a).message
    }
  }

  const total = sheetRows.length
  const summary: SyncSummary = { ...sum, total, writeback, at, details }
  await markSynced(list.id, new Set(recordIds.values()).size)
  await recordSync(list.id, summary)
  await recordEvent(null, 'list_synced', { actor: actor.label, data: { listId: list.id, new: sum.new, updated: sum.updated, skipped: sum.skipped, errors: sum.errors } }).catch(() => {})
  return summary
}

/** Writes the five status columns for rows 2..N, one range per column. A row that changed in the sheet while we worked keeps what is there. */
async function writeBack(o: {
  sid: string
  title: string
  plan: ReturnType<typeof planHeaders>
  a: GoogleSheetsAccess
  spec: AgentListSpec
  mapping: Record<string, string>
  before: string[][]
  recordIds: Map<number, string>
  state: Map<string, { status: string; last: string; outcome: string }>
  notes: Map<number, Note>
  at: string
}): Promise<string> {
  const now = (await readSheetValues(o.sid, wholeSheetRange(o.title), o.a.accessToken)) as string[][]
  const planned = o.plan.headers
  const nowHeaders = (now[0] ?? []).map(cell)
  if (planned.some((h, i) => nowHeaders[i] !== h)) return 'skipped: the sheet header changed during the sync'
  const phoneCol = o.mapping[o.spec.phoneField] ? o.plan.headers.findIndex(h => columnKey(h) === columnKey(o.mapping[o.spec.phoneField])) : -1
  const sig = (row: string[] | undefined) => `${cell(row?.[o.plan.idx.jeffi_id])}|${phoneCol >= 0 ? cell(row?.[phoneCol]) : ''}`
  const last = Math.max(o.before.length, now.length)
  if (last < 2) return 'ok'
  const cols = Object.fromEntries(STATUS_COLUMNS.map(c => [c, [] as string[][]])) as Record<(typeof STATUS_COLUMNS)[number], string[][]>
  let stale = 0
  for (let i = 1; i < last; i++) {
    const rowNo = i + 1
    const cur = now[i]
    const same = i < o.before.length && sig(o.before[i]) === sig(cur)
    const id = o.recordIds.get(rowNo)
    const nt = o.notes.get(rowNo)
    const st = id ? o.state.get(id) : undefined
    const mine: Record<(typeof STATUS_COLUMNS)[number], string | null> =
      !same || (!id && !nt)
        ? { jeffi_id: null, jeffi_status: null, jeffi_last_attempt: null, jeffi_outcome: null, jeffi_synced_at: null }
        : {
            jeffi_id: id ?? null,
            jeffi_status: st?.status ?? nt?.status ?? '',
            jeffi_last_attempt: st?.last ?? '',
            jeffi_outcome: st ? st.outcome : nt?.outcome ?? '',
            jeffi_synced_at: o.at,
          }
    if (!same && i < o.before.length && (id || nt)) stale++
    for (const c of STATUS_COLUMNS) cols[c].push([mine[c] ?? cell(cur?.[o.plan.idx[c]])])
  }
  await writeSheetValuesBatch(
    o.sid,
    STATUS_COLUMNS.map(c => {
      const L = columnLetter(o.plan.idx[c])
      return { range: tabRange(o.title, `${L}2:${L}${last}`), values: cols[c] }
    }),
    o.a.accessToken
  )
  return stale ? `ok (${stale} row${stale > 1 ? 's' : ''} changed in the sheet during the sync and were left for the next one)` : 'ok'
}
