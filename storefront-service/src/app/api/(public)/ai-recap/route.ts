export const maxDuration = 120

import { NextRequest, NextResponse } from 'next/server'
import { storefrontAiGate, storefrontAiField, cartPromptLines } from '@/lib/shared/storefront-ai'
import { storeDescriptorForPrompt } from '@/lib/catalog/brand'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { withSign } from '@/components/visitor/prices'

export const dynamic = 'force-dynamic'

interface CartLine {
  name?: string
  category?: string | null
  brand?: string | null
  qty?: number
}

// The checkout's 2-3 sentence order recap, written by the store's fast text model through the gateway.
export async function POST(request: NextRequest) {
  const blocked = await storefrontAiGate()
  if (blocked) return blocked

  let body: { cart?: CartLine[]; total?: number | null; itemCount?: number | null }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const cartLines = cartPromptLines(body.cart)
  if (!cartLines) return NextResponse.json({ error: 'cart required' }, { status: 400 })
  const { currency } = await getStoreRegion()
  const summary = [
    Number(body.itemCount) > 0 ? `${Math.min(999, Math.floor(Number(body.itemCount)))} items` : null,
    Number.isFinite(Number(body.total)) && body.total != null ? `total ${withSign(Number(body.total).toFixed(2), currency)}` : null,
  ]
    .filter(Boolean)
    .join(', ')

  const prompt =
    `You are a friendly shopping assistant for ${await storeDescriptorForPrompt()}. ` +
    'Write a warm, concise 2-3 sentence recap of what the customer is about to buy, noting how the items fit together and reassuring them. ' +
    'Do not invent products or prices.\n\n' +
    `### Cart\n${cartLines}${summary ? `\nSummary: ${summary}` : ''}\n\n` +
    'Return JSON: {"text":"<recap>"}'

  return storefrontAiField(prompt, 'text', 'storefront_recap')
}
