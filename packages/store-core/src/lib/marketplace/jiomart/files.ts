import { query, queryMany } from '@/lib/shared/db'
import type { AdapterCreds, ChannelFileKind, ListingStateRow } from '../registry'
import { cellText, readSheet, type SheetData } from '../sheet'
import { jiomartKonnect } from './adapter'
import { JIOMART, connectVia, locationIds } from './channel'
import { jiomartListings } from './listings'
import { readJiomartQcLog } from './listing-template'
import { ORDER_REPORT_FIELDS, orderReportEvents, orderReportProblems, suggestOrderReportColumns, type KnownItem, type OrderReportMapping } from './order-report'
import { JIOMART_FILE_FIELDS, fillJiomartFile, inspectJiomartFile, jiomartFileProblems, suggestJiomartFileColumns, type JiomartFileMapping } from './stock-file'

// JioMart's files, both ways: the Order & Return Report and the QC log in, the price and stock file out. The payout
// file goes through the shared settlements import (SETTLEMENT_SYNONYMS.jiomart). Ingest and stock are imported when
// used: both read the kits, which list these.

const badRequest = (message: string, status = 400) => Object.assign(new Error(message), { status })

function sheetInfo(sheet: SheetData) {
  const samples = Object.fromEntries(
    sheet.headers.map(h => [h, sheet.rows.slice(0, 50).map(r => cellText(r[h])).find(Boolean)?.slice(0, 60) ?? null]).filter(([, v]) => v != null)
  ) as Record<string, string>
  return { headers: sheet.headers, rows: sheet.rows.length, samples }
}

/** The SKU of each line already in, by its Order Item ID, for a report without a SKU column. */
async function knownItems(sheet: SheetData, mapping: OrderReportMapping): Promise<Map<string, KnownItem>> {
  const col = mapping.line_id
  const ids = col ? [...new Set(sheet.rows.map(r => cellText(r[col])).filter(Boolean))] : []
  if (!ids.length) return new Map()
  const rows = await queryMany<{ line_id: string; sku: string | null }>(
    `SELECT i.external_line_id AS line_id, max(i.sku) AS sku
       FROM marketplace_order_items i JOIN marketplace_orders o ON o.id = i.marketplace_order_id
      WHERE o.channel = $1 AND i.external_line_id = ANY($2::text[])
      GROUP BY i.external_line_id`,
    [JIOMART, ids]
  )
  return new Map(rows.filter(r => r.sku).map(r => [r.line_id, { sku: r.sku! }]))
}

const orderReport: ChannelFileKind = {
  direction: 'in',
  fields: ORDER_REPORT_FIELDS,
  inspect: async buf => sheetInfo(readSheet(buf)),
  suggest: suggestOrderReportColumns,
  problems: orderReportProblems,
  async run({ buf, mapping, creds, commit }) {
    const sheet = readSheet(buf)
    const m = mapping as OrderReportMapping
    const { events, errors } = orderReportEvents(sheet, m, await knownItems(sheet, m))
    if (!commit) return { ready: events.length, errors }
    if (creds.mode === 'mock') throw badRequest('Switch JioMart to Live or Sandbox to read real reports.', 409)
    if (!events.length) throw badRequest(errors[0] ?? 'No orders were found in this file.')
    const { recordEvents, processEvents } = await import('../ingest')
    const { ids, duplicates } = await recordEvents(JIOMART, events, 'manual')
    await processEvents(ids, 20_000)
    const rows = ids.length
      ? await queryMany<{ status: string; n: number; error: string | null }>(
          `SELECT status, count(*)::int AS n, max(last_error) AS error FROM marketplace_webhook_events WHERE id = ANY($1::uuid[]) GROUP BY status`,
          [ids]
        )
      : []
    const count = (s: string) => rows.find(r => r.status === s)?.n ?? 0
    return {
      ready: events.length,
      errors,
      summary: { imported: count('done'), unchanged: duplicates, pending: count('pending'), failed: count('failed'), error: rows.find(r => r.status !== 'done' && r.error)?.error ?? null },
    }
  },
}

// The QC log names its own columns: nothing to map.
const qcLog: ChannelFileKind = {
  direction: 'in',
  fields: [],
  async inspect(buf) {
    const { rejected } = readJiomartQcLog(buf)
    return { headers: [], rows: rejected.length, samples: {} }
  },
  suggest: () => ({}),
  problems: () => [],
  async run({ buf, commit }) {
    const { rejected, problems } = readJiomartQcLog(buf)
    if (problems.length && !rejected.length) throw badRequest(problems.join(' '))
    if (!commit) return { ready: rejected.length, errors: problems, summary: { rejected: rejected.slice(0, 50) } }
    let marked = 0
    for (const r of rejected) {
      const res = await query(
        `UPDATE marketplace_listings SET status = 'rejected', issues = $3::jsonb, synced_at = now(), updated_at = now()
          WHERE channel = $1 AND (lower(marketplace_sku) = lower($2) OR lower(our_sku) = lower($2))`,
        [JIOMART, r.sku, JSON.stringify(r.reasons)]
      )
      marked += res.rowCount ?? 0
    }
    return { ready: rejected.length, errors: problems, summary: { marked, unknown: rejected.length - Math.min(marked, rejected.length) } }
  },
}

// Price and stock into the file the seller downloaded from the portal: its own columns, never invented ones.
const stockFile: ChannelFileKind = {
  direction: 'out',
  fields: JIOMART_FILE_FIELDS,
  inspect: inspectJiomartFile,
  suggest: suggestJiomartFileColumns,
  problems: jiomartFileProblems,
  async run({ buf, mapping, creds, commit, filename }) {
    if (!commit) return { ready: 0, errors: [] }
    const { marketStockRows, planPush, primaryWarehouse, stockSettings } = await import('../stock')
    const [rows, { buffer }] = await Promise.all([marketStockRows(JIOMART, primaryWarehouse(creds)), stockSettings(JIOMART)])
    // A product the store doesn't list on JioMart gets stock 0 (planPush) and no price.
    const units = new Map(planPush(rows, buffer).map(p => [p.row.sku.trim().toLowerCase(), { quantity: p.qty, price: p.row.our_price == null || p.row.listed === false ? null : Number(p.row.our_price) }]))
    if (!units.size) throw badRequest('Map your products to JioMart SKUs on the Listings tab first.', 409)
    const result = await fillJiomartFile(buf, mapping as JiomartFileMapping, units, locationIds(creds.fields)[0] ?? null)
    if (!result.filled) throw badRequest('No row matched a mapped listing. Check the SKU column.')
    const base = filename.replace(/\.xlsx$/i, '').replace(/[^A-Za-z0-9._ -]/g, '_') || 'jiomart-stock'
    return { file: result.buffer, filename: `${base}-filled.xlsx`, counts: { filled: result.filled, unmatched: result.unmatched, aboveMrp: result.aboveMrp } }
  },
}

export const JIOMART_FILE_KINDS: Record<string, ChannelFileKind> = { order_report: orderReport, qc_log: qcLog, stock_file: stockFile }

/** Konnect's view of each SKU; with files there is nothing to ask. */
export async function jiomartListingStates(creds: AdapterCreds, skus: string[]): Promise<ListingStateRow[]> {
  if (connectVia(creds.fields) === 'files') throw badRequest('With files JioMart tells nothing here: its seller portal shows each listing.', 409)
  return (await jiomartListings(jiomartKonnect(creds), skus)).map(l => ({ sku: l.sku, state: l.state, sentence: l.sentence }))
}
