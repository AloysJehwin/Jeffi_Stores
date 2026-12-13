import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { parseBody } from '@/lib/shared/validate'
import { providerForOrder } from '@/lib/shipping/providers'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { adminApi } from '@/lib/i18n/api-text'

const Schema = z
  .object({
    name: z.string().nullish(),
    phone: z.string().nullish(),
    add: z.string().nullish(),
    products_desc: z.string().nullish(),
    gm: z.number().nullish(),
    shipment_height: z.number().nullish(),
    shipment_width: z.number().nullish(),
    shipment_length: z.number().nullish(),
  })
  .refine(d => Object.values(d).some(v => v !== undefined), { message: 'At least one field required' })

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    const mpRefusal = await marketplaceRefusalFor(id, 'shipment_update')
    if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })

    const order = await queryOne<{ awb_number: string | null; shipping_provider: string | null; provider_order_id: string | null; provider_shipment_id: string | null }>(
      'SELECT awb_number, shipping_provider, provider_order_id, provider_shipment_id FROM orders WHERE id = $1',
      [id]
    )

    if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })
    if (!order.awb_number) return NextResponse.json({ error: await adminApi('noAwbNumberForThisOrder') }, { status: 404 })

    const raw = await request.json().catch(() => null)
    if (!raw) return NextResponse.json({ error: await adminApi('invalidJson') }, { status: 400 })
    const parsed = parseBody(Schema, raw)
    if (!parsed.ok) return parsed.response
    const { name, phone, add, products_desc, gm, shipment_height, shipment_width, shipment_length } = parsed.data

    const provider = providerForOrder(order)
    const result = await provider.updateShipment(
      { awb: order.awb_number, providerOrderId: order.provider_order_id, providerShipmentId: order.provider_shipment_id },
      { name, phone, address: add, productDesc: products_desc, weightGrams: gm, heightCm: shipment_height, widthCm: shipment_width, lengthCm: shipment_length },
      undefined
    )
    if (!result.ok) {
      if (result.error.includes('API key not configured')) return NextResponse.json({ error: await adminApi('delhiveryApiKeyNotConfigured') }, { status: 503 })
      return NextResponse.json({ error: result.error, details: result.details }, { status: 502 })
    }
    const data = result.raw

    return NextResponse.json({ success: true, raw: data })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
