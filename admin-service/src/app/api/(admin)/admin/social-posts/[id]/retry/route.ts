import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { retryPost } from '@/lib/social/posts'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const post = await retryPost(await socialOwner(admin), (await params).id)
  return post ? NextResponse.json({ ok: true, post }) : NextResponse.json({ error: 'Only failed or cancelled posts can be retried' }, { status: 409 })
}
