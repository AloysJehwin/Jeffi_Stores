import type { NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { previewPath } from '@controller/lib/store-preview/model'
import { previewByToken } from '@controller/lib/store-preview/store'
import { takePreview } from '@controller/lib/store-preview/take'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// "Make this my store" on a preview's bar. Signed out: the sign-in, which comes back here. Signed in: the sign-up form,
// filled with what the preview knows. Only the owner's own draft changes, and only where it is still empty.

export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const p = await previewByToken(token)
  // The preview's page says that it is gone.
  if (!p) redirect(previewPath(token))
  const owner = await resolveOwnerSession((await cookies()).get(OWNER_COOKIE)?.value, extractSessionSignals(request)).catch(() => null)
  if (!owner) redirect(`/signin?next=${encodeURIComponent(`${previewPath(token)}/take`)}`)
  // Sign-up works without what the preview knows.
  await takePreview(p, owner.id).catch(e => console.error('[store-preview] take failed:', (e as Error)?.message || e))
  redirect('/onboard')
}
