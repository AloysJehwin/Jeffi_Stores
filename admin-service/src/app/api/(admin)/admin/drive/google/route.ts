import { NextRequest, NextResponse } from 'next/server'
import { driveActor } from '@/lib/drive/http'
import { canWrite } from '@/lib/drive/access'
import { workspaceStatus } from '@/lib/google-workspace/connection'
import { workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'

// Is a Google account linked, and which features has Google granted.
export async function GET(request: NextRequest) {
  const actor = await driveActor(request, 'drive:read')
  if (actor instanceof NextResponse) return actor
  try {
    return NextResponse.json(await workspaceStatus(canWrite(actor), actor.review), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return workspaceFailure(err, 'Google status')
  }
}
