import { NextRequest, NextResponse } from 'next/server'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { actorOf, channelError } from '@/lib/channels/route'
import { runChange } from '@/lib/channels/change-log'
import { readSetting, writeSettings } from '@/lib/google-ads/notify'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { queryMany } from '@/lib/shared/db'
import { AJIO_MAP } from './ajio'
import { AJIO_REPORT_KINDS, ajioMappingProblems, ajioReportFields, ajioReportRecords, reportOrderIds, suggestAjioColumns, type AjioMapping, type AjioReportKind, type KnownLine } from './ajio-reports'
import { processEvents, recordEvents } from './ingest'
import { eventsFrom } from './mapping'
import { cellText, readSheet, type SheetData } from './sheet'

// POST /api/admin/ajio/reports: a report downloaded from AJIO Seller Central. Previews with the saved
// (or suggested) column mapping; `commit=1` imports it through the same ingest as a push.

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const settingKey = (kind: AjioReportKind) => `ajio_report_mapping_${kind}`
const KIND_LABEL: Record<AjioReportKind, string> = { orders: 'order', shipments: 'shipment', returns: 'return' }

function parseMapping(raw: unknown): AjioMapping | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as AjioMapping) : null
  } catch {
    return null
  }
}

/** The saved mapping, when this file still has its required columns; columns it lacks are dropped. */
async function savedMapping(kind: AjioReportKind, headers: string[]): Promise<AjioMapping | null> {
  const saved = parseMapping(await readSetting(settingKey(kind)))
  if (!saved) return null
  const kept = Object.fromEntries(Object.entries(saved).filter(([, h]) => h && headers.includes(h)))
  return ajioMappingProblems(kind, kept, headers).length ? null : kept
}

/** Lines of the already imported orders a shipment or return report names. */
async function knownLines(orderIds: string[]): Promise<Map<string, KnownLine[]>> {
  const rows = await queryMany<{ external_order_id: string; line_id: string | null; sku: string | null; units: string | number; unit_price: string | number | null }>(
    `SELECT mo.external_order_id, i.external_line_id AS line_id, max(i.sku) AS sku, count(i.id) AS units, max(i.unit_price) AS unit_price
       FROM marketplace_orders mo
       LEFT JOIN marketplace_order_items i ON i.marketplace_order_id = mo.id
      WHERE mo.channel = 'ajio' AND mo.external_order_id = ANY($1::text[])
      GROUP BY mo.external_order_id, i.external_line_id`,
    [orderIds]
  )
  const out = new Map<string, KnownLine[]>()
  for (const r of rows) {
    const lines = out.get(r.external_order_id) ?? []
    if (r.line_id) lines.push({ lineId: r.line_id, sku: r.sku, units: Number(r.units) || 0, unitPrice: Number(r.unit_price) || 0 })
    out.set(r.external_order_id, lines)
  }
  return out
}

const samplesOf = (sheet: SheetData) =>
  Object.fromEntries(sheet.headers.map(h => [h, sheet.rows.slice(0, 50).map(r => cellText(r[h])).find(Boolean)?.slice(0, 60) ?? null]).filter(([, v]) => v != null))

async function importRecords(records: Record<string, unknown>[]) {
  const { ids, duplicates } = await recordEvents('ajio', eventsFrom('ajio', { orders: records }, AJIO_MAP.push), 'manual')
  await processEvents(ids, 20_000)
  const rows = ids.length
    ? await queryMany<{ status: string; n: number; error: string | null }>(
        `SELECT status, count(*)::int AS n, max(last_error) AS error FROM marketplace_webhook_events WHERE id = ANY($1::uuid[]) GROUP BY status`,
        [ids]
      )
    : []
  const count = (s: string) => rows.find(r => r.status === s)?.n ?? 0
  return { imported: count('done'), unchanged: duplicates, pending: count('pending'), failed: count('failed'), error: rows.find(r => r.status !== 'done' && r.error)?.error ?? null }
}

export async function ajioReportsImport(request: NextRequest, admin: AdminJWTPayload): Promise<NextResponse> {
  try {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return bad('Send the file as a form upload.')
    }
    const kind = String(form.get('kind') ?? '') as AjioReportKind
    if (!AJIO_REPORT_KINDS.includes(kind)) return bad('Pick which report this is.')
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) return bad('Choose the report file.')
    if (file.size > MAX_UPLOAD_BYTES) return bad('The file is larger than 15 MB.', 413)
    const creds = await resolveMarketplaceCreds('ajio')
    if (!creds) return bad('Connect AJIO first.', 409)

    const sheet = readSheet(Buffer.from(await file.arrayBuffer()))
    const mapping = parseMapping(form.get('mapping')) ?? (await savedMapping(kind, sheet.headers)) ?? suggestAjioColumns(kind, sheet.headers)
    const problems = ajioMappingProblems(kind, mapping, sheet.headers)
    const known = !problems.length && kind !== 'orders' ? await knownLines(reportOrderIds(sheet, mapping)) : undefined
    const { records, errors } = problems.length ? { records: [], errors: [] } : ajioReportRecords(kind, sheet, mapping, known)

    if (form.get('commit') !== '1') {
      return NextResponse.json({
        fields: ajioReportFields(kind),
        headers: sheet.headers,
        mapping,
        problems,
        rows: sheet.rows.length,
        samples: samplesOf(sheet),
        ready: records.length,
        skipped: errors.length,
        errors: errors.slice(0, 20),
      })
    }
    // Mock mode reads events with the mock adapter, which does not understand AJIO's records.
    if (creds.mode === 'mock') return bad('Switch AJIO to Live to import real reports.', 409)
    if (problems.length) return bad(problems.join(' '))
    if (!records.length) return bad(errors[0] ?? 'No orders were found in this file.')

    const outcome = await runChange(
      {
        channel: 'ajio',
        action: 'reports.import',
        entityType: 'order',
        summary: `Imported the AJIO ${KIND_LABEL[kind]} report ${file.name}: ${records.length} record(s)`,
        apply: async () => {
          const result = await importRecords(records)
          await writeSettings({ [settingKey(kind)]: JSON.stringify(mapping) })
          return result
        },
      },
      actorOf(admin),
      false
    )
    if (!outcome.ok) return bad(outcome.problems.join(' ') || 'The import was rejected')
    return NextResponse.json({ ok: true, ...outcome.result, skipped: errors.length, errors: errors.slice(0, 20) })
  } catch (e) {
    return channelError(e)
  }
}
