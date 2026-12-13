import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { browseRecords } from '@/lib/team-hub/browse'
import { BROWSE_KINDS } from '@/lib/team-hub/kinds'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Query = z.object({
  kind: z.enum(BROWSE_KINDS),
  page: z.coerce.number().int().min(1).max(40).default(1),
  filters: z.string().max(4000).default(''),
})

// One page of a kind's records under that list page's own filters, only for kinds this member can read.
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const sp = request.nextUrl.searchParams
  const q = Query.safeParse({ kind: sp.get('kind') ?? undefined, page: sp.get('page') ?? undefined, filters: sp.get('filters') ?? undefined })
  if (!q.success) return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  try {
    return NextResponse.json(await browseRecords({ id: admin.adminId, role: admin.role, scopes: admin.scopes }, q.data.kind, new URLSearchParams(q.data.filters), q.data.page))
  } catch (err) {
    return teamError(err, 'team-hub records browse')
  }
}
