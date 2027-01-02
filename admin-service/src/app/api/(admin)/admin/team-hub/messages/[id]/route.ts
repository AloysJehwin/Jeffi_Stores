import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isStoreOwner } from '@/lib/auth/scopes'
import { deleteMessage, editMessage } from '@/lib/team-hub/messages'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Edit = z.object({ body: z.string().trim().min(1).max(4000) })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await parseBody(request, Edit)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ message: await editMessage(admin.adminId, id, body.data.body) })
  } catch (err) {
    return teamError(err, 'team-hub message')
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    await deleteMessage(admin.adminId, id, undefined, isStoreOwner(admin.role))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub message')
  }
}
