import { NextRequest } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { syncEnquiries } from '@/lib/enquiries/sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/** New enquiries from the sources asked with the store's own key; each source is called only when its limits allow. */
export async function GET(req: NextRequest) {
  return channelCron(req, async () => null, syncEnquiries)
}
