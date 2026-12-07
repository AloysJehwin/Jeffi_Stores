import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { getTenant, setOwnDelhivery } from '@/lib/tenant-registry'
import { hasOwnDelhiveryToken } from '@/lib/integrations/resolve'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const PatchSchema = z.object({ own_delhivery: z.boolean() })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { tenantId } = await params
  const tenant = await getTenant(tenantId)
  if (!tenant) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })

  const parsed = parseBody(PatchSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { own_delhivery } = parsed.data

  // Jeffi Stores owns the central account: it ships on it, never on an own token.
  if (own_delhivery && tenantId === FLAGSHIP_TENANT_ID) {
    return NextResponse.json({ error: 'Jeffi Stores ships on the central Delhivery account.' }, { status: 409 })
  }

  // Enabling own-Delhivery without a connected token would leave the tenant unable to create AWBs
  // (own mode never falls back to the central token). Refuse it.
  if (own_delhivery && !(await hasOwnDelhiveryToken(tenantId))) {
    return NextResponse.json(
      { error: 'Cannot enable own-Delhivery: tenant has no connected Delhivery token.' },
      { status: 409 }
    )
  }

  await setOwnDelhivery(tenantId, own_delhivery)
  return NextResponse.json({ success: true, own_delhivery })
}
