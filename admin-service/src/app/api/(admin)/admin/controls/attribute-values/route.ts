import { NextRequest } from 'next/server'
import { attributeValuesResponse } from '@/lib/catalog/product-attribute-filters'
import { controlsOwner } from '../access'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const gate = await controlsOwner(request, 'controls:read')
  if (gate.denied) return gate.denied
  return attributeValuesResponse(request)
}
