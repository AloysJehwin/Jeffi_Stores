import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { shareRecord } from '@/lib/team-hub/share'
import { RECORD_KINDS } from '@/lib/team-hub/records'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const Body = z
  .object({ record: z.object({ kind: z.enum(RECORD_KINDS), id: uuid }), channelId: uuid.optional(), adminId: uuid.optional(), note: z.string().max(1000).optional() })
  .refine(b => !!b.channelId !== !!b.adminId, { message: 'Pick one place to share it' })

// Posts a record to a channel or a DM; the sharer must be able to read it.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, Body)
  if (!body.ok) return body.res
  try {
    return NextResponse.json(await shareRecord(admin.adminId, { id: admin.adminId, role: admin.role, scopes: admin.scopes }, body.data), { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub share')
  }
}
