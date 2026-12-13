import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { packingFail } from '@/lib/packing/http'
import { undoEvent } from '@/lib/packing/events'

export const dynamic = 'force-dynamic'

// POST /api/admin/packing/sessions/[id]/events/[eventId]/undo
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; eventId: string }> }) {
  const admin = await requireAdminScope(request, 'packing:write')
  if (admin instanceof NextResponse) return admin
  try {
    const { id, eventId } = await params
    return NextResponse.json({ event: await undoEvent(id, eventId) })
  } catch (e) {
    return packingFail(e)
  }
}
