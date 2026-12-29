export const maxDuration = 120

import { NextRequest, NextResponse } from 'next/server'
import { storefrontAiGate, storefrontAiField, clipField } from '@/lib/shared/storefront-ai'

export const dynamic = 'force-dynamic'

// The product page's one-line pitch, written by the store's fast text model through the gateway.

export async function POST(request: NextRequest) {
  const blocked = await storefrontAiGate()
  if (blocked) return blocked

  let body: { productName?: string; brand?: string | null; category?: string | null }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { productName, brand, category } = body
  if (!productName || typeof productName !== 'string' || productName.trim().length < 2) {
    return NextResponse.json({ error: 'productName required' }, { status: 400 })
  }

  const context = [clipField(productName), clipField(brand, 60), clipField(category, 60)].filter(Boolean).join(', ')
  const prompt = `Write exactly one sentence (max 20 words) describing what this product is and who it is best for. Be specific about the use case. No prices, no marketing fluff.\n\nProduct: ${context}\n\nReturn JSON: {"pitch":"<one sentence>"}`

  // The same product reads the same in a language: kept, so the gateway writes it once per store.
  return storefrontAiField(prompt, 'pitch', 'storefront_pitch', { keep: true })
}
