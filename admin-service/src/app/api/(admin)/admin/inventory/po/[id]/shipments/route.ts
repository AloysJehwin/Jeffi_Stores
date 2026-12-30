import { NextRequest } from 'next/server'
import { proxyAdminDocs } from '@/lib/documents/proxy'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  return proxyAdminDocs(request, `/admin/inventory/po/${id}/shipments`, 'inventory:read')
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  return proxyAdminDocs(request, `/admin/inventory/po/${id}/shipments`, 'inventory:write')
}
