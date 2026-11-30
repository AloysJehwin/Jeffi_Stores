import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

// /<id>, /<channel>/<slug>, /<id>/publish, /<id>/versions, /preview, /validate, /wa/submit-approval, /wa/sync-approval.
async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const scope = req.method === 'GET' ? 'templates:read' : 'templates:write'
  const admin = await requireAdminScope(req, scope)
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const { path } = await ctx.params
  return proxyStandardTemplates(req, `/v2/templates/${path.map(encodeURIComponent).join('/')}`, scope)
}

export const GET = handle
export const POST = handle
export const PUT = handle
export const DELETE = handle
