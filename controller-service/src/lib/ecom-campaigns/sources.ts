import { FLAGSHIP_TENANT_ID } from '@/lib/payments/wallet'
import { IntegrationNotConnectedError, resolveGoogleSheetsAccess, type GoogleSheetsAccess } from '@/lib/integrations/resolve'
import { listSheetTitles, readSheetValues, wholeSheetRange } from '@/lib/shared/google-sheets'
import { describeGoogleFailure, extractSpreadsheetId } from '@/lib/import/google-sync'
import { ImportError } from '@controller/lib/outreach/import'
import { matrixToTable, type Table } from '@controller/lib/outreach/list-sync'
import { pool } from './suppression'
import type { PlatformKind } from './types'

// Where a dataset's rows come from besides an upload: a Google Sheet on the platform's Sheets connection (the same one
// outreach lists use, read only), or platform data.

async function access(): Promise<GoogleSheetsAccess> {
  try {
    return await resolveGoogleSheetsAccess(FLAGSHIP_TENANT_ID)
  } catch (e) {
    if (e instanceof IntegrationNotConnectedError) throw new ImportError('Google Sheets is not connected for the platform. Connect it in Integrations first.', 409)
    const f = describeGoogleFailure(e, 'connect to Google')
    throw new ImportError(f.error, f.status)
  }
}

export interface SheetRead {
  spreadsheetId: string
  sheetTitle: string
  tabs: string[]
  table: Table
}

/** The sheet's tab (the first one when none is named) as a table; the first row is the header row. */
export async function readSheet(sheetUrl: string, sheetTitle?: string | null): Promise<SheetRead> {
  const sid = extractSpreadsheetId(sheetUrl)
  if (!sid) throw new ImportError('That does not look like a Google Sheets link or id.')
  const a = await access()
  try {
    const tabs = await listSheetTitles(sid, a.accessToken)
    const title = sheetTitle?.trim() || tabs[0]
    if (!title) throw new ImportError('The spreadsheet has no tabs.')
    if (!tabs.includes(title)) throw new ImportError(`The spreadsheet has no tab named "${title}".`)
    const table = matrixToTable(await readSheetValues(sid, wholeSheetRange(title), a.accessToken))
    if (!table.headers.length) throw new ImportError('The sheet is empty. The first row must be the header row.')
    return { spreadsheetId: sid, sheetTitle: title, tabs, table }
  } catch (e) {
    if (e instanceof ImportError) throw e
    const f = describeGoogleFailure(e, 'read the Google Sheet')
    const share = a.serviceAccountEmail && ['no_access', 'not_found', 'unknown'].includes(f.code) ? ` Share the sheet with ${a.serviceAccountEmail} as Viewer.` : ''
    throw new ImportError(`${f.error}${share}`, f.status)
  }
}

const day = (col: string) => `to_char(${col} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`

const PLATFORM_SQL: Record<PlatformKind, string> = {
  owners: `
    SELECT o.name AS "Name", o.email AS "Email", o.phone AS "Phone", t.display_name AS "Store", t.slug AS "Store slug",
           t.status AS "Store status", p.name AS "Plan", t.subscription_status AS "Subscription", ${day('o.created_at')} AS "Signed up",
           (SELECT count(*) FROM owner_tenants x WHERE x.owner_id = o.id)::text AS "Stores", COALESCE(o.preferred_locale, '') AS "Language"
      FROM owners o
      JOIN LATERAL (SELECT t.* FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id WHERE ot.owner_id = o.id ORDER BY ot.created_at LIMIT 1) t ON true
      LEFT JOIN plans p ON p.id = t.plan_id
     WHERE t.id <> $1
     ORDER BY o.created_at`,
  leads: `
    SELECT o.name AS "Name", o.email AS "Email", o.phone AS "Phone", COALESCE(d.current_step, 0)::text AS "Onboarding step",
           COALESCE(d.status, 'not started') AS "Onboarding status", COALESCE(d.data->'region'->>'country', '') AS "Country",
           CASE WHEN d.data->'region'->>'waitlist' = 'true' THEN 'yes' ELSE '' END AS "Waiting list", ${day('o.created_at')} AS "Signed up",
           ${day('COALESCE(d.updated_at, o.updated_at)')} AS "Last active"
      FROM owners o
      LEFT JOIN LATERAL (SELECT * FROM onboarding_drafts d WHERE d.owner_id = o.id ORDER BY d.updated_at DESC LIMIT 1) d ON true
     WHERE NOT EXISTS (SELECT 1 FROM owner_tenants ot WHERE ot.owner_id = o.id) AND o.merged_into IS NULL
     ORDER BY o.created_at`,
  enquiries: `
    SELECT DISTINCT ON (k) "Name", "Email", "Phone", "Subject", "Channel", "Status", "Last message" FROM (
      SELECT COALESCE(lower(COALESCE(c.contact_email, o.email)), COALESCE(c.contact_phone, o.phone)) AS k,
             COALESCE(c.contact_name, o.name) AS "Name", COALESCE(c.contact_email, o.email) AS "Email", COALESCE(c.contact_phone, o.phone) AS "Phone",
             c.subject AS "Subject", c.channel AS "Channel", c.status AS "Status", ${day('COALESCE(c.last_message_at, c.created_at)')} AS "Last message",
             COALESCE(c.last_message_at, c.created_at) AS at
        FROM owner_support_conversations c LEFT JOIN owners o ON o.id = c.owner_id) q
     WHERE k IS NOT NULL ORDER BY k, at DESC`,
  outreach: `
    SELECT owner_name AS "Name", phone AS "Phone", business_name AS "Business", city AS "City", category AS "Category",
           status AS "Outreach status", language AS "Language", CASE WHEN consent_whatsapp_at IS NOT NULL THEN 'yes' ELSE '' END AS "Consent"
      FROM outreach_contacts
     WHERE opted_out_at IS NULL AND ($1::uuid IS NULL OR list_id = $1)
     ORDER BY created_at`,
}

export const PLATFORM_LABELS: Record<PlatformKind, string> = {
  owners: 'Store owners and merchants',
  leads: 'Sign-up leads (no store yet)',
  enquiries: 'Support enquiries',
  outreach: 'Outreach contacts',
}

/** Query rows as a table, the same shape a file or sheet gives. */
export function toTable(headers: string[], rows: Record<string, unknown>[]): Table {
  return {
    headers,
    rows: rows.map((row, i) => {
      const cells = headers.map(h => (row[h] == null ? '' : String(row[h])))
      return { row: i + 2, cells, values: Object.fromEntries(headers.map((h, j) => [h, cells[j]])) }
    }),
  }
}

/** Platform data as a table. */
export async function readPlatform(kind: PlatformKind, listId?: string | null): Promise<Table> {
  const r = await pool().query(PLATFORM_SQL[kind], [kind === 'owners' ? FLAGSHIP_TENANT_ID : kind === 'outreach' ? listId ?? null : undefined].filter(v => v !== undefined))
  return toTable(r.fields.map(f => f.name), r.rows)
}

export async function outreachLists(): Promise<{ id: string; name: string; row_count: number }[]> {
  const r = await pool().query(`SELECT id, name, row_count FROM outreach_lists ORDER BY created_at DESC LIMIT 200`)
  return r.rows
}
