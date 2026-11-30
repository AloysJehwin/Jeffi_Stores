import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

// The editor's short-link button: { destination_url, kind, variant_id } → messaging-service's shortener as the platform.
export async function POST(req: NextRequest) {
  const admin = await requireAdminScope(req, 'templates:write')
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return proxyStandardTemplates(req, '/short-links', 'templates:write')
}
