import { NextRequest, NextResponse } from 'next/server'
import { adminFor, ownerFor } from '@/lib/support/http'
import { deleteCatalog, getCommerce, patchCommerceSettings, postCatalog } from '@/lib/whatsapp/profile-api'

export const dynamic = 'force-dynamic'

// Catalogs connected to the number's WhatsApp account, the cart and catalog switches, and the Social Posts catalog on offer.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read')
  if (admin instanceof NextResponse) return admin
  return getCommerce()
}

// Connect a catalog: { catalogId }. Store owner only.
export async function POST(request: NextRequest) {
  const admin = await ownerFor(request)
  if (admin instanceof NextResponse) return admin
  return postCatalog(request)
}

// Disconnect a catalog: { catalogId }.
export async function DELETE(request: NextRequest) {
  const admin = await ownerFor(request)
  if (admin instanceof NextResponse) return admin
  return deleteCatalog(request)
}

// { isCatalogVisible?, isCartEnabled? }
export async function PATCH(request: NextRequest) {
  const admin = await ownerFor(request)
  if (admin instanceof NextResponse) return admin
  return patchCommerceSettings(request)
}
