import { NextResponse } from 'next/server'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { PackingError } from './types'

/** A packing failure as the JSON the bench shows; anything unexpected is a 500. */
export function packingFail(e: unknown): NextResponse {
  if (e instanceof PackingError) return NextResponse.json({ error: e.message, ...(e.extra ?? {}) }, { status: e.status })
  console.error('[packing]', e)
  return NextResponse.json({ error: (e as Error)?.message || 'Packing failed' }, { status: 500 })
}

export const adminName = (a: Pick<AdminJWTPayload, 'first_name' | 'last_name' | 'email'>) => `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim() || a.email || null

export async function readJson(request: Request): Promise<Record<string, any>> {
  const b = await request.json().catch(() => null)
  return b && typeof b === 'object' ? b : {}
}
