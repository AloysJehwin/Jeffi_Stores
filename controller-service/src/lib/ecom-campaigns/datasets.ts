import type { PoolClient } from 'pg'
import { ImportError } from '@controller/lib/outreach/import'
import { fileToTable, type Table } from '@controller/lib/outreach/list-sync'
import { autoMapping, MAX_DATASET_ROWS, prepareTable, toContact, type ContactRow, type Prepared } from './contacts'
import { readScenario } from './scenarios/audience'
import type { ScenarioKey } from './scenarios/catalog'
import { readPlatform, readSheet } from './sources'
import { pool, suppressedAmong } from './suppression'
import type { Consent, Contact, Dataset, DatasetSource, Mapping, PlatformKind, SyncSummary } from './types'

// Datasets: create from a file, a Google Sheet, rows typed by hand or platform data; sync, remap and edit rows.

export type Origin =
  | { source: 'upload'; fileName: string; buf: Buffer }
  | { source: 'google_sheet'; sheetUrl: string; sheetTitle?: string | null }
  | { source: 'manual'; columns: string[] }
  | { source: 'platform'; kind: PlatformKind; listId?: string | null }
  | { source: 'platform'; scenario: ScenarioKey; after: number }

async function readOrigin(o: Origin): Promise<{ table: Table; ref: Dataset['source_ref']; tabs?: string[] }> {
  if (o.source === 'upload') return { table: fileToTable(o.buf, o.fileName), ref: { fileName: o.fileName.slice(0, 200) } }
  if (o.source === 'google_sheet') {
    const s = await readSheet(o.sheetUrl, o.sheetTitle)
    return { table: s.table, ref: { spreadsheetId: s.spreadsheetId, sheetTitle: s.sheetTitle }, tabs: s.tabs }
  }
  if ('scenario' in o) return { table: await readScenario(o.scenario, o.after), ref: { scenario: o.scenario, after: o.after } }
  if (o.source === 'platform') return { table: await readPlatform(o.kind, o.listId), ref: { kind: o.kind, ...(o.listId ? { listId: o.listId } : {}) } }
  const headers = [...new Set(o.columns.map(c => c.trim()).filter(Boolean))].slice(0, 50)
  return { table: { headers, rows: [] }, ref: {} }
}

function checkSize(t: Table) {
  if (t.rows.length > MAX_DATASET_ROWS) throw new ImportError(`Too many rows (${t.rows.length}). A dataset holds at most ${MAX_DATASET_ROWS}.`)
}

export interface DatasetPreview {
  headers: string[]
  mapping: Mapping
  total: number
  valid: number
  invalid: number
  duplicates: number
  suppressed: number
  rows: { row: number; name: string | null; email: string | null; phone: string | null; company: string | null; city: string | null; email_valid: boolean; phone_valid: boolean; consent: Consent }[]
  errors: { row: number; reason: string }[]
  sheetTitle?: string
  tabs?: string[]
}

/** What a source would give with this mapping: nothing is written. */
export async function previewOrigin(o: Origin, given: Mapping | null, defaultConsent: Consent): Promise<DatasetPreview> {
  const { table, ref, tabs } = await readOrigin(o)
  checkSize(table)
  const mapping = autoMapping(table.headers, given)
  const p = prepareTable(table, mapping, defaultConsent)
  const blocked = await suppressedAmong(p.contacts.filter(c => c.email_valid).map(c => c.email!), p.contacts.filter(c => c.phone_valid).map(c => c.phone!))
  return {
    headers: table.headers,
    mapping,
    total: table.rows.length,
    valid: p.contacts.length,
    invalid: p.invalid,
    duplicates: p.duplicates,
    suppressed: p.contacts.filter(c => (c.email && blocked.has(c.email)) || (c.phone && blocked.has(c.phone))).length,
    rows: p.contacts.slice(0, 20).map(c => ({ row: c.source_row ?? 0, name: c.name, email: c.email, phone: c.phone, company: c.company, city: c.city, email_valid: c.email_valid, phone_valid: c.phone_valid, consent: c.consent })),
    errors: p.errors.slice(0, 50),
    ...(tabs ? { sheetTitle: ref.sheetTitle, tabs } : {}),
  }
}

const COLS = 'row_key, name, email, phone, company, city, tags, fields, raw, email_valid, phone_valid, consent, source_row'

/** Upserts by row_key; a row edited by hand keeps its values. With prune, rows the source no longer has go (hand-made ones and those in `spare` stay). */
async function writeContacts(c: PoolClient, datasetId: string, rows: ContactRow[], prune: boolean, spare: string[] = []): Promise<{ inserted: number; updated: number; removed: number }> {
  let inserted = 0
  let updated = 0
  for (let i = 0; i < rows.length; i += 1000) {
    const r = await c.query(
      `INSERT INTO ecom_campaign_contacts (dataset_id, ${COLS})
       SELECT $1, ${COLS} FROM jsonb_to_recordset($2::jsonb) AS x(row_key text, name text, email text, phone text, company text, city text, tags text[], fields jsonb, raw jsonb, email_valid boolean, phone_valid boolean, consent text, source_row int)
       ON CONFLICT (dataset_id, row_key) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email, phone = EXCLUDED.phone, company = EXCLUDED.company,
         city = EXCLUDED.city, tags = EXCLUDED.tags, fields = EXCLUDED.fields, raw = EXCLUDED.raw, email_valid = EXCLUDED.email_valid,
         phone_valid = EXCLUDED.phone_valid, consent = CASE WHEN ecom_campaign_contacts.consent = 'opted_out' THEN 'opted_out' ELSE EXCLUDED.consent END,
         source_row = EXCLUDED.source_row, updated_at = now()
       WHERE NOT ecom_campaign_contacts.manual AND (ecom_campaign_contacts.raw, ecom_campaign_contacts.consent) IS DISTINCT FROM (EXCLUDED.raw, EXCLUDED.consent)
       RETURNING (xmax = 0) AS inserted`,
      [datasetId, JSON.stringify(rows.slice(i, i + 1000))]
    )
    for (const row of r.rows) row.inserted ? inserted++ : updated++
  }
  let removed = 0
  if (prune) {
    const r = await c.query(`DELETE FROM ecom_campaign_contacts WHERE dataset_id = $1 AND NOT manual AND NOT (row_key = ANY($2::text[]))`, [datasetId, [...rows.map(x => x.row_key), ...spare]])
    removed = r.rowCount ?? 0
  }
  await c.query(`UPDATE ecom_campaign_datasets SET row_count = (SELECT count(*) FROM ecom_campaign_contacts WHERE dataset_id = $1), updated_at = now() WHERE id = $1`, [datasetId])
  return { inserted, updated, removed }
}

/** Which of these are stored already, about the same shop (an owner can have two): their row_keys. */
async function storedAs(c: PoolClient, datasetId: string, rows: ContactRow[]): Promise<string[]> {
  const r = await c.query(
    `SELECT DISTINCT k.row_key FROM ecom_campaign_contacts k JOIN jsonb_to_recordset($2::jsonb) AS x(row_key text, company text) ON x.row_key = k.row_key AND x.company IS NOT DISTINCT FROM k.company
      WHERE k.dataset_id = $1`,
    [datasetId, JSON.stringify(rows.map(x => ({ row_key: x.row_key, company: x.company })))]
  )
  return r.rows.map(x => x.row_key)
}

const summary = (p: Prepared, total: number, w: { inserted: number; updated: number; removed: number }, error?: string): SyncSummary => ({
  total, ...w, invalid: p.invalid, duplicates: p.duplicates, error: error ?? null, at: new Date().toISOString(),
})

async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect()
  try {
    await c.query('BEGIN')
    const out = await fn(c)
    await c.query('COMMIT')
    return out
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    c.release()
  }
}

export async function createDataset(o: { name: string; origin: Origin; mapping?: Mapping | null; defaultConsent: 'opted_in' | 'unknown'; actor: string | null }): Promise<{ dataset: Dataset; sync: SyncSummary; errors: Prepared['errors'] }> {
  const { table, ref } = await readOrigin(o.origin)
  checkSize(table)
  const mapping = autoMapping(table.headers, o.mapping)
  if (o.origin.source !== 'manual' && !mapping.email && !mapping.phone) throw new ImportError('Map a column to email or phone: a contact needs one of them.')
  const p = prepareTable(table, mapping, o.defaultConsent)
  return tx(async c => {
    const d = await c.query(
      `INSERT INTO ecom_campaign_datasets (name, source, source_ref, mapping, columns, default_consent, created_by, last_synced_at) VALUES ($1,$2,$3,$4,$5,$6,$7, now()) RETURNING id`,
      [o.name.slice(0, 160), o.origin.source, JSON.stringify(ref), JSON.stringify(mapping), table.headers, o.defaultConsent, o.actor]
    )
    const id = d.rows[0].id as string
    const sync = summary(p, table.rows.length, await writeContacts(c, id, p.contacts, false))
    await c.query(`UPDATE ecom_campaign_datasets SET last_sync = $2 WHERE id = $1`, [id, JSON.stringify(sync)])
    return { dataset: (await getDataset(id, c))!, sync, errors: p.errors }
  })
}

export async function getDataset(id: string, c: { query: PoolClient['query'] } = pool()): Promise<Dataset | null> {
  const r = await c.query(`SELECT * FROM ecom_campaign_datasets WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

export async function listDatasets(): Promise<(Dataset & { valid_email: number; valid_phone: number; opted_out: number })[]> {
  const r = await pool().query(
    `SELECT d.*, COALESCE(s.valid_email, 0)::int AS valid_email, COALESCE(s.valid_phone, 0)::int AS valid_phone, COALESCE(s.opted_out, 0)::int AS opted_out
       FROM ecom_campaign_datasets d
       LEFT JOIN (SELECT dataset_id, count(*) FILTER (WHERE email_valid) AS valid_email, count(*) FILTER (WHERE phone_valid) AS valid_phone,
                         count(*) FILTER (WHERE consent = 'opted_out') AS opted_out FROM ecom_campaign_contacts GROUP BY dataset_id) s ON s.dataset_id = d.id
      ORDER BY d.created_at DESC`
  )
  return r.rows
}

/** Re-reads a sheet or platform source; uploads and hand-made datasets have nothing to fetch, so they re-map their stored rows. */
export const syncDataset = async (id: string): Promise<SyncSummary> => (await refreshDataset(id)).sync

/** syncDataset, and the contacts (row_key) of shops that could not be read. They stay as they are; nobody writes to them on a guess. */
export async function refreshDataset(id: string): Promise<{ sync: SyncSummary; unread: string[] }> {
  const d = await getDataset(id)
  if (!d) throw new ImportError('Dataset not found.', 404)
  const lock = await pool().query(`UPDATE ecom_campaign_datasets SET sync_lock_until = now() + interval '5 minutes' WHERE id = $1 AND (sync_lock_until IS NULL OR sync_lock_until < now()) RETURNING id`, [id])
  if (!lock.rowCount) throw new ImportError('A sync of this dataset is already running.', 409)
  try {
    let table: Table
    let lost: Table['rows'] = []
    if (d.source === 'google_sheet') table = (await readSheet(d.source_ref.spreadsheetId!, d.source_ref.sheetTitle)).table
    else if (d.source_ref.scenario) ({ unread: lost, ...table } = await readScenario(d.source_ref.scenario as ScenarioKey, d.source_ref.after ?? 0))
    else if (d.source === 'platform') table = await readPlatform(d.source_ref.kind!, d.source_ref.listId)
    else return { sync: await remapDataset(id, d.mapping), unread: [] }
    checkSize(table)
    const p = prepareTable(table, d.mapping, d.default_consent)
    // Each by itself: of one owner's two shops prepareTable keeps the first.
    const gone = lost.flatMap(row => prepareTable({ headers: table.headers, rows: [row] }, d.mapping, d.default_consent).contacts)
    return await tx(async c => {
      const unread = gone.length ? await storedAs(c, id, gone) : []
      const s = summary(p, table.rows.length, await writeContacts(c, id, p.contacts.filter(x => !unread.includes(x.row_key)), true, unread))
      await c.query(`UPDATE ecom_campaign_datasets SET columns = $2, last_synced_at = now(), last_sync = $3 WHERE id = $1`, [id, table.headers, JSON.stringify(s)])
      return { sync: s, unread }
    })
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    await pool().query(`UPDATE ecom_campaign_datasets SET last_sync = COALESCE(last_sync, '{}'::jsonb) || jsonb_build_object('error', $2::text, 'at', now()) WHERE id = $1`, [id, error.slice(0, 500)])
    throw e
  } finally {
    await pool().query(`UPDATE ecom_campaign_datasets SET sync_lock_until = NULL WHERE id = $1`, [id])
  }
}

/** A new mapping applied to the rows already stored (each contact keeps its raw source row). */
export async function remapDataset(id: string, given: Mapping): Promise<SyncSummary> {
  const d = await getDataset(id)
  if (!d) throw new ImportError('Dataset not found.', 404)
  const mapping = autoMapping(d.columns, given)
  const r = await pool().query(`SELECT id, raw, source_row, manual FROM ecom_campaign_contacts WHERE dataset_id = $1 AND NOT manual`, [id])
  const table: Table = { headers: d.columns, rows: r.rows.map(x => ({ row: x.source_row ?? 0, cells: d.columns.map(h => String(x.raw?.[h] ?? '')), values: {} })) }
  const p = prepareTable(table, mapping, d.default_consent)
  return tx(async c => {
    await c.query(`UPDATE ecom_campaign_datasets SET mapping = $2, updated_at = now() WHERE id = $1`, [id, JSON.stringify(mapping)])
    const s = summary(p, table.rows.length, await writeContacts(c, id, p.contacts, true))
    await c.query(`UPDATE ecom_campaign_datasets SET last_sync = $2 WHERE id = $1`, [id, JSON.stringify(s)])
    return s
  })
}

export async function updateDataset(id: string, patch: { name?: string; default_consent?: 'opted_in' | 'unknown'; auto_sync?: boolean }): Promise<Dataset | null> {
  const r = await pool().query(
    `UPDATE ecom_campaign_datasets SET name = COALESCE($2, name), default_consent = COALESCE($3, default_consent), auto_sync = COALESCE($4, auto_sync), updated_at = now() WHERE id = $1 RETURNING *`,
    [id, patch.name ?? null, patch.default_consent ?? null, patch.auto_sync ?? null]
  )
  return r.rows[0] ?? null
}

export async function deleteDataset(id: string): Promise<boolean> {
  const r = await pool().query(`DELETE FROM ecom_campaign_datasets WHERE id = $1`, [id])
  return (r.rowCount ?? 0) > 0
}

export async function listContacts(datasetId: string, o: { q?: string; limit: number; offset: number }): Promise<{ rows: Contact[]; total: number }> {
  const q = o.q?.trim() || null
  const where = `dataset_id = $1 AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%' OR email ILIKE '%' || $2 || '%' OR phone ILIKE '%' || $2 || '%' OR company ILIKE '%' || $2 || '%')`
  const [rows, total] = await Promise.all([
    pool().query(`SELECT id, dataset_id, name, email, phone, company, city, tags, fields, email_valid, phone_valid, consent, source_row, manual, updated_at FROM ecom_campaign_contacts WHERE ${where} ORDER BY source_row NULLS LAST, created_at LIMIT $3 OFFSET $4`, [datasetId, q, o.limit, o.offset]),
    pool().query(`SELECT count(*)::int AS n FROM ecom_campaign_contacts WHERE ${where}`, [datasetId, q]),
  ])
  return { rows: rows.rows, total: total.rows[0]?.n ?? 0 }
}

export interface RowInput {
  name?: string | null
  email?: string | null
  phone?: string | null
  company?: string | null
  city?: string | null
  tags?: string | null
  consent?: Consent
  fields?: Record<string, string>
}

function rowFrom(input: RowInput, fallback: Consent): ContactRow {
  const raw: Record<string, string> = { Name: input.name ?? '', Email: input.email ?? '', Phone: input.phone ?? '', Company: input.company ?? '', City: input.city ?? '', Tags: input.tags ?? '' }
  const mapping: Mapping = { name: 'Name', email: 'Email', phone: 'Phone', company: 'Company', city: 'City', tags: 'Tags' }
  const res = toContact({ ...raw, ...(input.fields ?? {}) }, mapping, input.consent ?? fallback, null)
  if ('error' in res) throw new ImportError(res.error)
  return res.contact
}

/** A row typed by hand (or a stored row edited): marked manual, so a sync leaves it as it is. */
export async function saveRow(datasetId: string, contactId: string | null, input: RowInput): Promise<Contact> {
  const d = await getDataset(datasetId)
  if (!d) throw new ImportError('Dataset not found.', 404)
  const c = rowFrom(input, d.default_consent)
  const vals = [c.name, c.email, c.phone, c.company, c.city, c.tags, JSON.stringify(c.fields), c.email_valid, c.phone_valid, input.consent ?? c.consent]
  try {
    const r = contactId
      ? await pool().query(
          `UPDATE ecom_campaign_contacts SET name=$3, email=$4, phone=$5, company=$6, city=$7, tags=$8, fields=$9, email_valid=$10, phone_valid=$11, consent=$12, row_key=$13, manual=true, updated_at=now()
            WHERE id = $2 AND dataset_id = $1 RETURNING *`,
          [datasetId, contactId, ...vals, c.row_key]
        )
      : await pool().query(
          `INSERT INTO ecom_campaign_contacts (dataset_id, name, email, phone, company, city, tags, fields, email_valid, phone_valid, consent, row_key, manual)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true) RETURNING *`,
          [datasetId, ...vals, c.row_key]
        )
    if (!r.rows[0]) throw new ImportError('Row not found.', 404)
    await pool().query(`UPDATE ecom_campaign_datasets SET row_count = (SELECT count(*) FROM ecom_campaign_contacts WHERE dataset_id = $1), updated_at = now() WHERE id = $1`, [datasetId])
    return r.rows[0]
  } catch (e: any) {
    if (e?.code === '23505') throw new ImportError('Another row in this dataset already has that email or phone.', 409)
    throw e
  }
}

export async function deleteRow(datasetId: string, contactId: string): Promise<boolean> {
  const r = await pool().query(`DELETE FROM ecom_campaign_contacts WHERE id = $1 AND dataset_id = $2`, [contactId, datasetId])
  await pool().query(`UPDATE ecom_campaign_datasets SET row_count = (SELECT count(*) FROM ecom_campaign_contacts WHERE dataset_id = $1) WHERE id = $1`, [datasetId])
  return (r.rowCount ?? 0) > 0
}

/** Datasets on a Google Sheet or platform data that are due a refresh (hourly; a failed sync also waits an hour). */
export async function dueSyncs(limit = 3): Promise<string[]> {
  const r = await pool().query(
    `SELECT id FROM ecom_campaign_datasets WHERE auto_sync AND source IN ('google_sheet','platform') AND (sync_lock_until IS NULL OR sync_lock_until < now())
       AND (last_synced_at IS NULL OR last_synced_at < now() - interval '1 hour')
       AND (last_sync->>'at' IS NULL OR (last_sync->>'at')::timestamptz < now() - interval '1 hour') ORDER BY last_synced_at NULLS FIRST LIMIT $1`,
    [limit]
  )
  return r.rows.map(x => x.id)
}

export const isDatasetSource = (v: unknown): v is DatasetSource => ['upload', 'google_sheet', 'manual', 'platform'].includes(String(v))
