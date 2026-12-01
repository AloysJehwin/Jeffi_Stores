import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { stream } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Support events of the store's own WhatsApp chats, for the chat list and the open conversation.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read', { passive: true })
  if (admin instanceof NextResponse) return admin
  return stream(request)
}
