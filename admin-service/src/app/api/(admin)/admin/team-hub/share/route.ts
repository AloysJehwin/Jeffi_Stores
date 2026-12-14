import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { shareLink, shareRecord } from '@/lib/team-hub/share'
import { RECORD_KINDS } from '@/lib/team-hub/records'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const uuid = z.string().uuid()
const link = z.object({ url: z.string().url().max(2000).refine(u => /^https?:\/\//.test(u)), title: z.string().max(300).optional() })
const Body = z
  .object({ record: z.object({ kind: z.enum(RECORD_KINDS), id: uuid }).optional(), link: link.optional(), channelId: uuid.optional(), adminId: uuid.optional(), note: z.string().max(1000).optional() })
  .refine(b => !!b.channelId !== !!b.adminId, { message: 'Pick one place to share it' })
  .refine(b => !!b.record !== !!b.link, { message: 'Share a record or a link' })

// Posts a record or a link to a channel or a DM; the sharer must be able to read it.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, Body)
  if (!body.ok) return body.res
  try {
    const { record, link, ...rest } = body.data
    const out = record
      ? await shareRecord(admin.adminId, { id: admin.adminId, role: admin.role, scopes: admin.scopes }, { record, ...rest })
      : await shareLink(admin.adminId, { link: link!, ...rest })
    return NextResponse.json(out, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub share')
  }
}
