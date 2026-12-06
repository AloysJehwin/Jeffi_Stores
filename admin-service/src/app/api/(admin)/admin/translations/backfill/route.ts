import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { estimateBackfill, setTranslationPaused, startBackfill, storeSummary, TranslationInputError } from '@/lib/i18n/content/admin'

export const dynamic = 'force-dynamic'

// The store-wide job touches every content entity: it needs each one's scope. A test pins these to the registry.
const READ_SCOPES = ['products:read', 'categories:read', 'brands:read', 'reviews:read', 'settings:read', 'coupons:read', 'campaigns:read', 'mailer:read']
const WRITE_SCOPES = ['products:write', 'categories:write', 'brands:write', 'reviews:write', 'settings:write', 'coupons:write', 'campaigns:write', 'mailer:write']

export async function GET(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!READ_SCOPES.every(s => hasScope(admin.role, admin.scopes, s))) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const [estimate, store] = await Promise.all([estimateBackfill(), storeSummary()])
  return NextResponse.json({ estimate, store })
}

export async function POST(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!WRITE_SCOPES.every(s => hasScope(admin.role, admin.scopes, s))) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const body = await req.json().catch(() => null)
  const action = body && typeof body === 'object' ? (body as { action?: unknown }).action : undefined
  try {
    if (action === 'start') {
      const inr = Number((body as { estimateInr?: unknown }).estimateInr)
      if (!Number.isFinite(inr) || inr < 0) return NextResponse.json({ error: 'estimateInr is required' }, { status: 400 })
      await startBackfill({ adminId: admin.adminId, estimateInr: inr })
    } else if (action === 'pause' || action === 'resume') {
      await setTranslationPaused(action === 'pause')
    } else {
      return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }
  } catch (err) {
    if (err instanceof TranslationInputError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
  return NextResponse.json({ ok: true, store: await storeSummary() })
}
