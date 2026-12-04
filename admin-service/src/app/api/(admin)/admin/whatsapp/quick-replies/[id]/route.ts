import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { quickReplyDelete, quickReplyUpdate } from '@/lib/whatsapp/api-actions'

export const dynamic = 'force-dynamic'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return quickReplyUpdate(request, (await params).id)
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return quickReplyDelete((await params).id)
}
