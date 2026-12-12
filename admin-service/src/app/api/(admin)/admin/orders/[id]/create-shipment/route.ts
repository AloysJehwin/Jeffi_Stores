import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { createOrderShipment } from '@/lib/shipping/create-shipment'
import { isProviderId } from '@/lib/shipping/providers'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const body = (await request.json().catch(() => ({}))) ?? {}
    const provider = isProviderId(body.provider) ? body.provider : null
    // Measured boxes (packing station); anything malformed is ignored and the estimate is used.
    const packages = Array.isArray(body.packages)
      ? body.packages
          .map((p: any) => ({ weightGrams: Number(p?.weightGrams), lengthCm: Number(p?.lengthCm), breadthCm: Number(p?.breadthCm), heightCm: Number(p?.heightCm) }))
          .filter((p: any) => p.weightGrams > 0 && p.lengthCm > 0 && p.breadthCm > 0 && p.heightCm > 0)
      : null
    const r = await createOrderShipment(id, { pickupLocation: body.pickupLocation, provider, packages })
    return NextResponse.json(r.body, { status: r.ok ? (r.status ?? 200) : r.status })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
