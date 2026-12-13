import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { cookies } from 'next/headers'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { getOwnerTenants } from '@/lib/tenant-registry'
import { controllerApi } from '@/lib/i18n/api-text'
import { COURIER_RULES, ShippingSettingsError, loadShippingSettings, saveShippingSettings } from '@controller/lib/ecom/shipping-settings'

export const dynamic = 'force-dynamic'

const PutSchema = z.object({
  tenantId: z.string().uuid(),
  defaultProvider: z.enum(['delhivery', 'shiprocket']).optional(),
  courierRule: z.enum(COURIER_RULES).optional(),
  generateWebhookToken: z.boolean().optional(),
})

async function ownedTenant(request: NextRequest, tenantId: string | null) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return { error: NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 }) }
  if (!tenantId) return { error: NextResponse.json({ error: await controllerApi('tenantidRequired') }, { status: 400 }) }
  const tenant = (await getOwnerTenants(owner.id)).find(t => t.id === tenantId)
  if (!tenant) return { error: NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 }) }
  return { tenant }
}

function fail(e: unknown) {
  if (e instanceof ShippingSettingsError) return NextResponse.json({ error: e.message }, { status: e.status })
  return NextResponse.json({ error: 'Could not reach the store. Try again shortly.' }, { status: 502 })
}

// GET ?tenantId=... → the store's default carrier, Shiprocket courier rule and whether a webhook token is set.
export async function GET(request: NextRequest) {
  const gate = await ownedTenant(request, request.nextUrl.searchParams.get('tenantId'))
  if ('error' in gate) return gate.error
  try {
    return NextResponse.json(await loadShippingSettings(gate.tenant.id))
  } catch (e) {
    return fail(e)
  }
}

// PUT → save any of the settings; a generated webhook token is returned once.
export async function PUT(request: NextRequest) {
  const parsed = PutSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })
  const gate = await ownedTenant(request, parsed.data.tenantId)
  if ('error' in gate) return gate.error
  const { tenantId: _tenantId, ...patch } = parsed.data
  try {
    const saved = await saveShippingSettings(gate.tenant.id, patch)
    return NextResponse.json({ ok: true, ...saved, ...(await loadShippingSettings(gate.tenant.id)) })
  } catch (e) {
    return fail(e)
  }
}
