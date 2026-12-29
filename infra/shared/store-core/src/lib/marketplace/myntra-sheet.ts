import { NextRequest, NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { runChange } from '@/lib/channels/change-log'
import { actorOf, channelError } from '@/lib/channels/route'
import { writeSettings } from '@/lib/google-ads/notify'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { loadSellableUnits, type SellableUnit } from './catalog-load'
import { recordSubmittedUnits } from './listings'
import { myntraArticlesKey } from './myntra-listings'
import { getAdapter } from './registry'
import { normHeader } from './sheet'

// POST /api/admin/myntra/listings/submit with a file: the filled category sheet goes to Myntra as it
// is, and the units whose SKUs are on it are tracked against the task.

const MAX_BYTES = 5 * 1024 * 1024
const MAX_ROWS = 5000
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

/** Which of our SKUs the sheet carries, and which sit on each vendor article number's rows. */
export function readCatalogueSheet(buf: Buffer, skus: Set<string>): { rows: number; found: Set<string>; articles: Record<string, string[]> } {
  const wb = XLSX.read(buf, { type: 'buffer' })
  const sheets = wb.SheetNames.map(n => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, blankrows: false, defval: null, raw: true }))
  const text = (v: unknown) => String(v ?? '').trim().toLowerCase()
  const headerAt = (rows: unknown[][]) => rows.slice(0, 20).findIndex(r => r.some(c => normHeader(String(c ?? '')) === 'vendorarticlenumber'))
  // The data sheet is the one with the article column; instructions and master lists are skipped.
  const marked = sheets.filter(rows => headerAt(rows) >= 0)
  const found = new Set<string>()
  const articles: Record<string, string[]> = {}
  let count = 0
  for (const rows of marked.length ? marked : sheets) {
    const at = headerAt(rows)
    const column = at < 0 ? -1 : rows[at].findIndex(c => normHeader(String(c ?? '')) === 'vendorarticlenumber')
    for (const row of rows.slice(at + 1)) {
      count++
      const mine = row.map(text).filter(v => v && skus.has(v))
      mine.forEach(v => found.add(v))
      const article = column < 0 ? '' : text(row[column])
      if (article && mine.length) articles[article] = [...new Set([...(articles[article] ?? []), ...mine])]
    }
  }
  return { rows: count, found, articles }
}

const skuOf = (u: SellableUnit) => (u.listing?.marketplaceSku || u.ourSku || '').trim().toLowerCase()

export async function myntraSheetSubmit(request: NextRequest, admin: AdminJWTPayload): Promise<NextResponse> {
  try {
    const file = (await request.formData()).get('file')
    if (!(file instanceof File) || !file.size) return bad('Choose the filled catalogue sheet.')
    if (!/\.xlsx$/i.test(file.name) || file.name.length > 150) return bad('Myntra takes an .xlsx file with a name of at most 150 characters.')
    if (file.size > MAX_BYTES) return bad('Myntra takes sheets up to 5 MB.', 413)
    const creds = await resolveMarketplaceCreds('myntra')
    if (!creds) return bad('Connect Myntra first.', 409)
    const adapter = getAdapter('myntra', creds)
    if (!adapter.submitSheet) return bad('This Myntra connection cannot upload sheets.', 409)

    const data = Buffer.from(await file.arrayBuffer())
    const units = new Map((await loadSellableUnits('myntra', { images: false })).filter(skuOf).map(u => [skuOf(u), u]))
    const sheet = readCatalogueSheet(data, new Set(units.keys()))
    const listed = [...sheet.found].map(sku => units.get(sku)!)
    const blocked = listed.filter(u => u.brandBlocked)
    const off = listed.filter(u => !u.listed)
    const outcome = await runChange(
      {
        channel: 'myntra',
        action: 'listings.sheet_upload',
        entityType: 'listing',
        summary: `Uploaded a catalogue sheet with ${listed.length} unit(s) to Myntra (${creds.mode})`,
        after: { file: file.name.slice(0, 150), units: listed.length },
        validate: () => [
          ...(sheet.rows > MAX_ROWS ? [`Myntra takes at most ${MAX_ROWS} rows in a sheet.`] : []),
          // Without a match the brand approval can't be checked.
          ...(listed.length ? [] : ['None of your SKUs are on this sheet. Fill it with "Fill a listing template" first.']),
          ...(blocked.length ? [`The brand is not approved for Myntra: remove ${blocked.slice(0, 5).map(skuOf).join(', ')}.`] : []),
          ...(off.length ? [`Your store does not list ${off.slice(0, 5).map(skuOf).join(', ')} on Myntra: remove them, or switch them on under Products.`] : []),
        ],
        apply: async () => {
          const { taskId } = await adapter.submitSheet!({ name: file.name, data })
          await writeSettings({ [myntraArticlesKey(taskId)]: JSON.stringify(sheet.articles) })
          await recordSubmittedUnits('myntra', taskId, listed)
          return { taskId }
        },
      },
      actorOf(admin),
      false
    )
    if (!outcome.ok || !outcome.result) return NextResponse.json({ error: outcome.problems.join(' ') || 'Myntra did not take the sheet' }, { status: 400 })
    return NextResponse.json({ ok: true, submitted: listed.length, tasks: [outcome.result.taskId] })
  } catch (e) {
    return channelError(e)
  }
}
