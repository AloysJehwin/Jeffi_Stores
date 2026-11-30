import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

// Templates (master control): the standard email, SMS and WhatsApp templates every store and the flagship use.
// GET ?channel= lists them, POST creates one. Platform administrator only; the proxy forwards as the platform tenant
// with the standards claim (it re-appends the query string, so pass the bare path).
async function forward(req: NextRequest, scope: 'templates:read' | 'templates:write') {
  const admin = await requireAdminScope(req, scope)
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return proxyStandardTemplates(req, '/v2/templates', scope)
}

export const GET = (req: NextRequest) => forward(req, 'templates:read')
export const POST = (req: NextRequest) => forward(req, 'templates:write')
