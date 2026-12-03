import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { listSecrets, SECRET_NAME, upsertSecret } from '@controller/lib/outreach/workflows/secrets'
import { failure } from '../_shared'

export const dynamic = 'force-dynamic'

// GET → { secrets }: names and timestamps only, never values.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ secrets: await listSecrets() })
  } catch (e) {
    return failure(e)
  }
}

const Body = z.object({ name: z.string().regex(SECRET_NAME, 'Use capital letters, digits and underscores, starting with a letter'), value: z.string().min(1).max(10000) })

// POST { name, value } → 201 { secret }: creates or replaces a secret; the value is never returned.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ secret: await upsertSecret(parsed.data.name, parsed.data.value, admin) }, { status: 201 })
  } catch (e) {
    return failure(e)
  }
}
