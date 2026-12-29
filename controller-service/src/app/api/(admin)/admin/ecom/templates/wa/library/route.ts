import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { proxyStandardTemplates } from '@/lib/messaging/proxy'

// The WhatsApp template library for the platform's own number: GET browses it, POST adds picks as templates of the
// controller (no store has them until they are marked for it) and queues them, DELETE takes queued ones out. Platform
// administrator only.
async function forward(req: NextRequest) {
  const scope = req.method === 'GET' ? 'templates:read' : 'templates:write'
  const admin = await requireAdminScope(req, scope)
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  return proxyStandardTemplates(req, '/wa/library', scope)
}

export const GET = forward
export const POST = forward
export const DELETE = forward
