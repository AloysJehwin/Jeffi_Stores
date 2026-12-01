import { NextResponse } from 'next/server'
import type { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'

type Admin = Awaited<ReturnType<typeof requireAdminScope>>

/** Platform provider credentials (presence checks and tests): the controller only (Providers there). Every store
 *  admin, the flagship's owner included, is refused. */
export async function platformOwnerOnly(admin: Admin): Promise<Admin> {
  if (admin instanceof NextResponse) return admin
  const tenant = await resolveTenantId().catch(() => 'unknown')
  if (!isPlatformAdmin(admin.role) || tenant) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return admin
}
