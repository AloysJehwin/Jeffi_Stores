import { NextRequest, NextResponse } from 'next/server'
import { DRAFT_RESOURCES, DRAFT_RESOURCE_TYPES } from '@jeffi/draft-locks'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listDraftRequests } from '@/lib/admin/draft-requests'

export const dynamic = 'force-dynamic'

/**
 * The caller's draft requests: ?box=received (asked of them, as holder) | sent (theirs), &state=pending|all.
 * Only the caller's own rows, of draft types they can read.
 */
export async function GET(req: NextRequest) {
  const admin = await authenticateAdmin(req, { passive: true })
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const box = sp.get('box') === 'sent' ? 'sent' : 'received'
  const pendingOnly = sp.get('state') !== 'all'
  const types = DRAFT_RESOURCE_TYPES.filter(t => hasScope(admin.role, admin.scopes, DRAFT_RESOURCES[t].readScope))
  try {
    const items = await listDraftRequests(admin.adminId, box, types, pendingOnly)
    return NextResponse.json({ box, items })
  } catch (err) {
    console.error('[draft-requests] list', err)
    return NextResponse.json({ error: 'Could not load requests' }, { status: 500 })
  }
}
