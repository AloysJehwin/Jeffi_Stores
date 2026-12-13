import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { searchRecords, RECORD_KINDS } from '@/lib/team-hub/records'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Query = z.object({ q: z.string().trim().min(1).max(100), kind: z.enum(RECORD_KINDS).optional() })

// Finds records to share, only among the kinds this member can read.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const q = Query.safeParse({ q: sp.get('q') ?? '', kind: sp.get('kind') ?? undefined })
  if (!q.success) return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  try {
    return NextResponse.json({ hits: await searchRecords({ id: admin.adminId, role: admin.role, scopes: admin.scopes }, q.data.q, q.data.kind) })
  } catch (err) {
    return teamError(err, 'team-hub records')
  }
}
