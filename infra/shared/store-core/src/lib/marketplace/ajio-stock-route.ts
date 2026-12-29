import { NextRequest, NextResponse } from 'next/server'
import { channelError } from '@/lib/channels/route'
import { readSetting, writeSettings } from '@/lib/google-ads/notify'
import { resolveMarketplaceCreds, type MarketplaceCreds } from '@/lib/integrations/resolve'
import { AJIO_FILE_FIELDS, ajioFileProblems, fillAjioFile, inspectAjioFile, suggestAjioFileColumns, type AjioFileMapping, type AjioUnit } from './ajio-stock-file'
import { marketStockRows, planPush, primaryWarehouse, stockSettings } from './stock'

// POST /api/admin/ajio/stock/file: the inventory file downloaded from AJIO Seller Central. Previews its
// columns; `fill=1` returns it with our stock. Nothing reaches AJIO here, so nothing is marked pushed.

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const SETTING = 'ajio_stock_file_mapping'
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

function parseMapping(raw: unknown): AjioFileMapping | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as AjioFileMapping) : null
  } catch {
    return null
  }
}

async function savedMapping(headers: string[]): Promise<AjioFileMapping | null> {
  const saved = parseMapping(await readSetting(SETTING))
  if (!saved) return null
  const kept = Object.fromEntries(Object.entries(saved).filter(([, h]) => h && headers.includes(h))) as AjioFileMapping
  return ajioFileProblems(kept, headers).length ? null : kept
}

async function ourUnits(creds: MarketplaceCreds): Promise<Map<string, AjioUnit>> {
  const [rows, { buffer }] = await Promise.all([marketStockRows('ajio', primaryWarehouse(creds)), stockSettings('ajio')])
  return new Map(planPush(rows, buffer).map(p => [p.row.sku.trim().toLowerCase(), { quantity: p.qty, price: p.row.our_price == null ? null : Number(p.row.our_price) }]))
}

export async function ajioStockFile(request: NextRequest): Promise<NextResponse> {
  try {
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return bad('Send the file as a form upload.')
    }
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) return bad('Choose the inventory file.')
    if (file.size > MAX_UPLOAD_BYTES) return bad('The file is larger than 15 MB.', 413)
    const creds = await resolveMarketplaceCreds('ajio')
    if (!creds) return bad('Connect AJIO first.', 409)
    const buf = Buffer.from(await file.arrayBuffer())

    if (form.get('fill') !== '1') {
      const info = await inspectAjioFile(buf)
      const mapping = (await savedMapping(info.headers)) ?? suggestAjioFileColumns(info.headers)
      return NextResponse.json({ fields: AJIO_FILE_FIELDS, mapping, ...info })
    }
    const mapping = parseMapping(form.get('mapping'))
    if (!mapping) return bad('Pick the columns to fill.')
    const units = await ourUnits(creds)
    if (!units.size) return bad('Map your products to AJIO SKUs on the Listings tab first.', 409)
    const result = await fillAjioFile(buf, mapping, units)
    if (!result.filled) return bad('No row matched a mapped listing. Check the SKU column.')
    await writeSettings({ [SETTING]: JSON.stringify(mapping) })
    const name = file.name.replace(/\.xlsx$/i, '').replace(/[^A-Za-z0-9._ -]/g, '_') || 'ajio-inventory'
    return new NextResponse(new Uint8Array(result.buffer), {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="${name}-filled.xlsx"`,
        'cache-control': 'no-store',
        'x-ajio-filled': String(result.filled),
        'x-ajio-unmatched': String(result.unmatched),
        'x-ajio-no-discount': String(result.noDiscount),
      },
    })
  } catch (e) {
    return channelError(e)
  }
}
