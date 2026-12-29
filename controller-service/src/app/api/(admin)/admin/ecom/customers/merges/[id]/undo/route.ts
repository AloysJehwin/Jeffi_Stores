import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { undoMerge } from '@controller/lib/customers/merge'
import { mergeGate } from '@controller/lib/customers/merge-access'

export const dynamic = 'force-dynamic'

// The way back from a customer merge (founder and platform admins only, lib/customers/merge-access): what moved goes
// back, both sign in again, the merged customer as itself. Logged.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await mergeGate(request)
  if (actor instanceof Response) return actor
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'notFound' }, { status: 404 })
  const result = await undoMerge(id, { actor, request })
  if (result.ok) return NextResponse.json(result)
  return NextResponse.json(result, { status: result.error === 'notFound' ? 404 : 409 })
}
