import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { PLATFORM_TENANT_ID } from '@/lib/messaging/tenant-senders'
import { canManageWhatsApp } from '@/lib/messaging/meta-connect'

// Settings > WhatsApp: anyone with settings:read sees it; only the store owner with settings:write changes it.
export async function platformOwner(request: NextRequest, scope: 'settings:read' | 'settings:write') {
  const write = scope === 'settings:write'
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'settings:read')) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const viewer = { role: admin.role, scopes: admin.scopes }
  if (write && !canManageWhatsApp(viewer)) return NextResponse.json({ error: 'Only the store owner can change WhatsApp' }, { status: 403 })
  const tenantId = (await resolveTenantId().catch(() => null)) ?? PLATFORM_TENANT_ID
  return { admin, viewer, tenantId }
}
