import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { controlPlanePool, getTenant } from '@/lib/tenant-registry'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { getTenantWallet, rechargeWallet } from '@/lib/payments/wallet'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Platform-admin view of a tenant's shipping wallet, plus manual credits (goodwill, Delhivery
// reversals). Platform host only (middleware 404s /api/admin/ecom on tenant hosts).
const CreditSchema = z.object({
  amountInr: z.number().positive().max(1_000_000),
  note: z.string().trim().min(1).max(300),
})

const UnlimitedSchema = z.object({ unlimited: z.boolean() })

async function gate(request: NextRequest, tenantId: string) {
  const refused = await controllerHostRefusal(request)
  if (refused) return { res: refused }
  const admin = await authenticateAdmin(request)
  if (!admin) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!isPlatformAdmin(admin.role)) return { res: NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }) }
  const tenant = await getTenant(tenantId)
  if (!tenant) return { res: NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 }) }
  return { admin, tenant }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params
  const g = await gate(request, tenantId)
  if ('res' in g) return g.res
  return NextResponse.json(await getTenantWallet(tenantId, 200))
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params
  const g = await gate(request, tenantId)
  if ('res' in g) return g.res

  const parsed = parseBody(CreditSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { amountInr, note } = parsed.data

  const result = await rechargeWallet({ tenantId, amountInr, note: `Platform credit — ${note}` })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })

  await logAdminAudit({
    adminId: g.admin.adminId,
    action: 'update',
    entityType: 'tenant',
    entityId: tenantId,
    summary: `Wallet credited ₹${amountInr} for tenant ${g.tenant.slug}`,
    i18n: { key: 'walletCredited', params: { amount: amountInr, tenant: g.tenant.slug } },
    metadata: { tenantId, amountInr, note, source: 'platform-admin' },
    request,
  }).catch(() => {})

  return NextResponse.json({ success: true, balance: result.balance })
}

/**
 * Grant or withdraw an unlimited wallet: charges are never refused for it but still debit and write the ledger.
 * Jeffi Stores' (kind 'flagship') is always unlimited and can't be turned off.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params
  const g = await gate(request, tenantId)
  if ('res' in g) return g.res

  const parsed = parseBody(UnlimitedSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { unlimited } = parsed.data
  if (!unlimited && g.tenant.kind === 'flagship') {
    return NextResponse.json({ error: "Jeffi Stores' wallet is always unlimited" }, { status: 409 })
  }

  await controlPlanePool().query(
    `INSERT INTO tenant_wallets (tenant_id, unlimited) VALUES ($1, $2)
     ON CONFLICT (tenant_id) DO UPDATE SET unlimited = EXCLUDED.unlimited, updated_at = now()`,
    [tenantId, unlimited]
  )

  await logAdminAudit({
    adminId: g.admin.adminId,
    action: 'update',
    entityType: 'tenant',
    entityId: tenantId,
    summary: `Unlimited wallet ${unlimited ? 'granted to' : 'withdrawn from'} tenant ${g.tenant.slug}`,
    i18n: { key: unlimited ? 'walletUnlimitedOn' : 'walletUnlimitedOff', params: { tenant: g.tenant.slug } },
    metadata: { tenantId, unlimited, source: 'platform-admin' },
    request,
  }).catch(() => {})

  return NextResponse.json({ success: true, unlimited })
}
