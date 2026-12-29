import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isStoreOwner } from '@/lib/auth/scopes'

type Admin = NonNullable<Awaited<ReturnType<typeof authenticateAdmin>>>
type Gate = { admin: Admin; denied?: undefined } | { admin?: undefined; denied: NextResponse }

/**
 * Controls is the store owner's alone: the role (no team member, custom role or controller session) and the scope,
 * which follows the plan. Every Controls route asks here.
 */
export async function controlsOwner(request: NextRequest, scope: 'controls:read' | 'controls:write'): Promise<Gate> {
  const admin = await authenticateAdmin(request)
  if (admin && isStoreOwner(admin.role) && hasScope(admin.role, admin.scopes, scope)) return { admin }
  const t = await getTranslations('admin.core')
  if (!admin) return { denied: NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 }) }
  return { denied: NextResponse.json({ error: t('api.controls.jobs.ownerOnly'), code: 'owner_only' }, { status: 403 }) }
}
