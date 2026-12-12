import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { cookies } from 'next/headers'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { controlPlanePool, getOwnerTenants, saveIntegrationCredential } from '@/lib/tenant-registry'
import { hasOwnDelhiveryToken, hasOwnShiprocketAuth } from '@/lib/integrations/resolve'
import { getProvider } from '@/lib/shipping/providers'
import { verifyDelhiveryToken } from '@/lib/shipping/delhivery'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const PutSchema = z.object({
  tenantId: z.string().uuid(),
  token: z.string().trim().min(8).max(200),
})

// Shiprocket: an API-user login (email + password), or a switch back to the platform account.
const ShiprocketPutSchema = z.union([
  z.object({
    tenantId: z.string().uuid(),
    provider: z.literal('shiprocket'),
    email: z.string().trim().email().max(200),
    password: z.string().min(4).max(200),
  }),
  z.object({ tenantId: z.string().uuid(), provider: z.literal('shiprocket'), mode: z.literal('platform') }),
])

async function ownShiprocketFlag(tenantId: string): Promise<boolean> {
  const res = await controlPlanePool()
    .query(`SELECT own_shiprocket FROM tenants WHERE id = $1`, [tenantId])
    .catch(() => null)
  return res?.rows[0]?.own_shiprocket === true
}

async function ownedTenant(request: NextRequest, tenantId: string | null) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return { error: NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 }) }
  if (!tenantId) return { error: NextResponse.json({ error: await controllerApi('tenantidRequired') }, { status: 400 }) }
  const tenant = (await getOwnerTenants(owner.id)).find(t => t.id === tenantId)
  if (!tenant) return { error: NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 }) }
  return { tenant }
}

// GET ?tenantId=... → how this store ships, and whether its own token is on file.
export async function GET(request: NextRequest) {
  const gate = await ownedTenant(request, request.nextUrl.searchParams.get('tenantId'))
  if ('error' in gate) return gate.error
  return NextResponse.json({
    ownDelhivery: gate.tenant.own_delhivery === true,
    tokenConnected: await hasOwnDelhiveryToken(gate.tenant.id),
    ownShiprocket: await ownShiprocketFlag(gate.tenant.id),
    shiprocketConnected: await hasOwnShiprocketAuth(gate.tenant.id),
  })
}

// PUT → replace the Delhivery API token of a store that ships on its own account. The delivery
// mode itself is not switched here: shipments stay tied to the account that created them, so
// moving between the platform account and an own account is a supported operation, not a toggle.
export async function PUT(request: NextRequest) {
  const raw = await request.json().catch(() => null)
  if (raw?.provider === 'shiprocket') return putShiprocket(request, raw)
  const parsed = PutSchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })

  const gate = await ownedTenant(request, parsed.data.tenantId)
  if ('error' in gate) return gate.error
  if (gate.tenant.own_delhivery !== true) {
    return NextResponse.json(
      { error: 'This store ships on the platform Delhivery account. Contact support to move to your own account.' },
      { status: 409 }
    )
  }

  const check = await verifyDelhiveryToken(parsed.data.token)
  if (check === 'invalid') {
    return NextResponse.json({ error: 'Delhivery did not accept this token. Check it and try again.' }, { status: 400 })
  }
  if (check === 'unverified') {
    return NextResponse.json(
      { error: 'Could not reach Delhivery to verify the token. Your current token is unchanged; try again shortly.' },
      { status: 502 }
    )
  }

  await saveIntegrationCredential({
    tenantId: gate.tenant.id,
    provider: 'delhivery',
    label: 'Delhivery',
    configEnc: encryptToken(JSON.stringify({ token: parsed.data.token })),
    meta: {},
  })
  return NextResponse.json({ ok: true, tokenConnected: true })
}

async function putShiprocket(request: NextRequest, raw: unknown) {
  const parsed = ShiprocketPutSchema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })
  const gate = await ownedTenant(request, parsed.data.tenantId)
  if ('error' in gate) return gate.error

  if ('mode' in parsed.data) {
    await controlPlanePool().query(`UPDATE tenants SET own_shiprocket = false, updated_at = now() WHERE id = $1`, [gate.tenant.id])
    return NextResponse.json({ ok: true, ownShiprocket: false, shiprocketConnected: await hasOwnShiprocketAuth(gate.tenant.id) })
  }

  const { email, password } = parsed.data
  const check = await getProvider('shiprocket').verifyCredentials({ email, password })
  if (check === 'invalid') {
    return NextResponse.json({ error: 'Shiprocket did not accept this login. Use an API user created in Shiprocket and try again.' }, { status: 400 })
  }
  if (check === 'unverified') {
    return NextResponse.json({ error: 'Could not reach Shiprocket to verify the login. Your current login is unchanged; try again shortly.' }, { status: 502 })
  }
  await saveIntegrationCredential({
    tenantId: gate.tenant.id,
    provider: 'shiprocket',
    label: 'Shiprocket',
    configEnc: encryptToken(JSON.stringify({ email, password })),
    meta: { email },
  })
  await controlPlanePool().query(`UPDATE tenants SET own_shiprocket = true, updated_at = now() WHERE id = $1`, [gate.tenant.id])
  return NextResponse.json({ ok: true, ownShiprocket: true, shiprocketConnected: true })
}
