import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { searchTenants } from '@controller/lib/owner-support/store'
import { listStoreOwners, OWNER_REFUSAL_TEXT, resolveTenantRef } from '@controller/lib/outreach/owners/contacts'
import { failure } from '../../workflows/_shared'

export const dynamic = 'force-dynamic'

// GET ?kind=store&q= → { stores: { id, slug, name, status, ownerEmail }[] } (newest when q is empty);
// GET ?kind=owner&tenant=<id, slug or name> → { store: { id, slug, name }, owners: { id, name, email, phoneLast4, phoneVerified }[] }, first owner = default.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const p = req.nextUrl.searchParams
  const kind = p.get('kind')
  try {
    if (kind === 'store') return NextResponse.json({ stores: await searchTenants((p.get('q') ?? '').trim().slice(0, 80), 8) })
    if (kind === 'owner') {
      const ref = (p.get('tenant') ?? '').trim()
      if (!ref) return NextResponse.json({ error: 'Give the store' }, { status: 400 })
      const r = await resolveTenantRef(ref)
      if (!r.ok) return NextResponse.json({ error: OWNER_REFUSAL_TEXT[r.reason] }, { status: 404 })
      const { id, slug, name } = r.tenant
      return NextResponse.json({ store: { id, slug, name }, owners: await listStoreOwners(id) })
    }
    return NextResponse.json({ error: 'Unknown lookup' }, { status: 400 })
  } catch (e) {
    return failure(e)
  }
}
