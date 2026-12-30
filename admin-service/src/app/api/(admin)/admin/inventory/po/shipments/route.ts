import { NextRequest } from 'next/server'
import { proxyAdminDocs } from '@/lib/documents/proxy'

export const dynamic = 'force-dynamic'

// What is on the way from suppliers (all, or ?supplier_id=), with late ones counted.
export async function GET(request: NextRequest) {
  return proxyAdminDocs(request, '/admin/inventory/po/shipments', 'inventory:read')
}
