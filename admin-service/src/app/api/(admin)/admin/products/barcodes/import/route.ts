import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { barcodeFail, readBody } from '@/lib/gtin-sync/http'
import { applySheet, previewSheet, readUpload, rowsFrom } from '@/lib/gtin-sync/sheet'

export const dynamic = 'force-dynamic'

const MAX_FILE = 10 * 1024 * 1024

/** The brand EAN sheet, in steps: a multipart upload ({ file }) answers its headers, suggested columns and rows;
 * { action: 'preview', rows: [{ part?, sku?, ean }] } reports the matches; { action: 'apply', rows } writes them. */
export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'products:write'), 'products:write', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  try {
    if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
      const file = (await request.formData()).get('file')
      if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a .xlsx or .csv file.' }, { status: 400 })
      if (file.size > MAX_FILE) return NextResponse.json({ error: 'The file is larger than 10 MB.' }, { status: 400 })
      return NextResponse.json(readUpload(Buffer.from(await file.arrayBuffer())))
    }
    const b = await readBody(request)
    if (b.action !== 'preview' && b.action !== 'apply') return NextResponse.json({ error: 'action must be preview or apply' }, { status: 400 })
    const rows = rowsFrom(b.rows)
    if (b.action === 'preview') return NextResponse.json({ preview: await previewSheet(rows) })
    return NextResponse.json(await applySheet(rows, admin.email ?? null))
  } catch (e) {
    return barcodeFail(e)
  }
}
