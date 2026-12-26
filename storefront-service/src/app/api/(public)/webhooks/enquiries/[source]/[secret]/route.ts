import type { NextRequest } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { receiveEnquiry } from '@/lib/enquiries/receive'

export const dynamic = 'force-dynamic'

interface Ctx {
  params: Promise<{ source: string; secret: string }>
}

/** One enquiry of IndiaMART or JustDial; the store is the Host. See lib/enquiries/receive. */
async function handle(request: NextRequest, { params }: Ctx) {
  const { source, secret } = await params
  return runWithAuditActor('enquiries', () => receiveEnquiry(source, secret, request))
}

// JustDial calls with GET, IndiaMART with POST.
export { handle as GET, handle as POST }
