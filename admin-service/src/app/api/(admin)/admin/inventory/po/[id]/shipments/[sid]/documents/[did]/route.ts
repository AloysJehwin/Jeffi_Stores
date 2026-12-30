import { NextRequest } from 'next/server'
import { proxyAdminDocs } from '@/lib/documents/proxy'
import { poPaperPolicy } from '@jeffi/api-contracts'

export const dynamic = 'force-dynamic'

// A shipment paper (PDF or photo): shown inline, never sniffed as anything else nor kept in a cache.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; sid: string; did: string }> }) {
  const { id, sid, did } = await params
  const res = await proxyAdminDocs(request, `/admin/inventory/po/${id}/shipments/${sid}/documents/${did}`, 'inventory:read')
  res.headers.set('x-content-type-options', 'nosniff')
  res.headers.set('cache-control', 'private, no-store')
  res.headers.set('content-security-policy', poPaperPolicy(res.headers.get('content-type')))
  return res
}
