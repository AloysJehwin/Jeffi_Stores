import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { decideCandidate } from '@/lib/gtin-sync/candidates'
import { barcodeFail, readBody, UUID } from '@/lib/gtin-sync/http'
import { findOnAmazon, productBarcodes } from '@/lib/gtin-sync/product'
import { amazonConfigured } from '@/lib/amazon/client'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** This product's units (level, ids, variation, SKU, part number, GTIN and source, ASIN), pending Amazon candidates and stray barcodes on a parent. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'products:read'), 'products:read', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'id is not valid' }, { status: 400 })
  try {
    return NextResponse.json(await productBarcodes(id))
  } catch (e) {
    return barcodeFail(e)
  }
}

/** "Find on Amazon": up to 30 units are matched now, a larger product is queued as an apply run. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'products:write'), 'products:write', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'id is not valid' }, { status: 400 })
  try {
    if (!(await amazonConfigured())) return NextResponse.json({ error: 'Connect your Amazon account first.' }, { status: 409 })
    return NextResponse.json(await findOnAmazon(id, admin.email ?? null))
  } catch (e) {
    return barcodeFail(e)
  }
}

/** { candidateId, action: 'confirm' | 'reject' }. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'products:write'), 'products:write', 'Barcodes')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const b = await readBody(request)
  if (!UUID.test(id) || typeof b.candidateId !== 'string' || !UUID.test(b.candidateId)) return NextResponse.json({ error: 'candidateId is not valid' }, { status: 400 })
  if (b.action !== 'confirm' && b.action !== 'reject') return NextResponse.json({ error: 'action must be confirm or reject' }, { status: 400 })
  try {
    return NextResponse.json({ ok: true, ...(await decideCandidate(b.candidateId, b.action, admin.email ?? null)) })
  } catch (e) {
    return barcodeFail(e)
  }
}
