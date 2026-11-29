import { NextRequest, NextResponse } from 'next/server'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { proxyUserOrAdminDocs } from '@/lib/documents/proxy'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return proxyUserOrAdminDocs(request, `/orders/${id}/invoice`)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const mpRefusal = await marketplaceRefusalFor(id, 'invoice')
  if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })
  return proxyUserOrAdminDocs(request, `/orders/${id}/invoice`)
}
