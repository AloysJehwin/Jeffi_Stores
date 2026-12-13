import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { generateItemLabelPDF } from '@/lib/documents/label-pdf'
import { findLabelSpec } from '@/lib/documents/label-sizes'
import { itemLabels, type ItemLabelMode } from '@/lib/packing/labels'
import { packingFail } from '@/lib/packing/http'
import { loadBench } from '@/lib/packing/sessions'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// GET /api/admin/packing/sessions/[id]/labels?size=&mode=line|unit&sheet=1&items=a,b&download=1
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'packing:read')
  if (admin instanceof NextResponse) return admin
  try {
    const { id } = await params
    const sp = request.nextUrl.searchParams
    const spec = findLabelSpec(sp.get('size'))
    if (!spec || spec.size === 'shelf-card') return NextResponse.json({ error: 'Choose a label size' }, { status: 400 })
    const mode: ItemLabelMode = sp.get('mode') === 'unit' ? 'unit' : 'line'
    const only = new Set((sp.get('items') ?? '').split(',').filter(Boolean))
    const bench = await loadBench(id)
    const items = only.size ? bench.items.filter(i => only.has(i.id)) : bench.items
    if (!items.length) return NextResponse.json({ error: 'No lines to label' }, { status: 400 })
    const pdf = await generateItemLabelPDF(itemLabels(items, bench.order.orderNumber, mode), sp.get('sheet') === '1', spec.size)
    const filename = `labels-${bench.order.orderNumber.replace(/[^\w-]+/g, '')}-${spec.size}.pdf`
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${sp.get('download') === '1' ? 'attachment' : 'inline'}; filename="${filename}"`,
        'Content-Length': String(pdf.length),
      },
    })
  } catch (e) {
    return packingFail(e)
  }
}
