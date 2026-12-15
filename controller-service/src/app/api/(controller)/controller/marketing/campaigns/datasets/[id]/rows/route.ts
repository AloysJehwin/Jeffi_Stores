import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard, notFound, UUID } from '@controller/lib/ecom-campaigns/api'
import { deleteRow, saveRow, type RowInput } from '@controller/lib/ecom-campaigns/datasets'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const CONSENT = ['opted_in', 'unknown', 'opted_out']

function rowInput(b: Record<string, any>): RowInput {
  const s = (v: unknown, n = 200) => (typeof v === 'string' ? v.slice(0, n) : null)
  const fields: Record<string, string> = {}
  if (b.fields && typeof b.fields === 'object') for (const [k, v] of Object.entries(b.fields).slice(0, 40)) if (typeof v === 'string') fields[k.slice(0, 60)] = v.slice(0, 500)
  return {
    name: s(b.name), email: s(b.email), phone: s(b.phone, 40), company: s(b.company), city: s(b.city, 120), tags: s(b.tags, 500),
    consent: CONSENT.includes(b.consent) ? b.consent : undefined, fields,
  }
}

// POST { name, email, phone, company, city, tags, consent, fields } → { contact } (typed by hand). PATCH { id, ... } edits a row. DELETE ?row=<id>.
export async function POST(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    if (!UUID.test(id)) return notFound()
    return NextResponse.json({ contact: await saveRow(id, null, rowInput(await body(req))) }, { status: 201 })
  } catch (e) {
    return failure(e, 'add row')
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    const b = await body(req)
    if (!UUID.test(id) || typeof b.id !== 'string' || !UUID.test(b.id)) return notFound()
    return NextResponse.json({ contact: await saveRow(id, b.id, rowInput(b)) })
  } catch (e) {
    return failure(e, 'edit row')
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    const row = req.nextUrl.searchParams.get('row') ?? ''
    return UUID.test(id) && UUID.test(row) && (await deleteRow(id, row)) ? NextResponse.json({ ok: true }) : notFound()
  } catch (e) {
    return failure(e, 'delete row')
  }
}
