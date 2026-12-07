import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { supportGate } from '@controller/lib/owner-support/access'
import { draftReply } from '@controller/lib/owner-support/ai-draft'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

/** An AI-suggested reply (AI gateway, store pricing). Nothing is sent or stored. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'reply')
  if (p instanceof NextResponse) return p
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
  try {
    const text = await draftReply(id, p.name)
    if (text === null) return NextResponse.json({ error: await controllerApi('conversationNotFound') }, { status: 404 })
    return NextResponse.json({ text })
  } catch (err) {
    console.error('[owner-support] draft failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: "The AI couldn't draft a reply right now. Write it yourself or try again." }, { status: 503 })
  }
}
