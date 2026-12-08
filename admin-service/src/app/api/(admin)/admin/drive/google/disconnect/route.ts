import { NextRequest, NextResponse } from 'next/server'
import { driveActor } from '@/lib/drive/http'
import { disconnectWorkspace } from '@/lib/google-workspace/oauth'
import { auditWorkspace, workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  try {
    const { revoked } = await disconnectWorkspace(actor.review)
    await auditWorkspace(request, actor.adminId, 'delete', 'Disconnected Google Workspace', { revoked })
    return NextResponse.json({ ok: true, revoked })
  } catch (err) {
    return workspaceFailure(err, 'Disconnect')
  }
}
