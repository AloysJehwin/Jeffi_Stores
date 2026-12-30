import { NextRequest } from 'next/server'
import { proxyAdminDocs } from '@/lib/documents/proxy'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; sid: string }> }) {
  const { id, sid } = await params
  return proxyAdminDocs(request, `/admin/inventory/po/${id}/shipments/${sid}/documents`, 'inventory:write')
}
