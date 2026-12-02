import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { chatList } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// The chat list: ?filter=all|unread|mine|unassigned|archived&label=&q=&cursor=, pinned first, then latest.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read', { passive: true })
  if (admin instanceof NextResponse) return admin
  return chatList(request, admin)
}
