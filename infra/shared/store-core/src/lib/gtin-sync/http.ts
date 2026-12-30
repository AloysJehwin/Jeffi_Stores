import { NextResponse } from 'next/server'
import { BarcodeError } from './types'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function barcodeFail(e: unknown): NextResponse {
  if (e instanceof BarcodeError) return NextResponse.json({ error: e.message }, { status: e.status })
  console.error('[gtin-sync]', e)
  return NextResponse.json({ error: (e as Error)?.message || 'Request failed' }, { status: 500 })
}

export async function readBody(request: Request): Promise<Record<string, any>> {
  const b = await request.json().catch(() => null)
  return b && typeof b === 'object' ? b : {}
}
