import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/shared/db'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { signInHosts } from '@/lib/auth/social/hosts'
import { verifyClick } from '@/lib/shared/click-links'

export const dynamic = 'force-dynamic'

// A destination is followed when this store signed the link, or when it is on one of the store's own hosts (mails sent
// before links were signed). Any other link was made by somebody else.
async function mayFollow(home: string, id: string | null, url: string, sig: string | null): Promise<boolean> {
  if (!URL.canParse(url)) return false
  const { protocol, host } = new URL(url)
  if (protocol !== 'https:' && protocol !== 'http:') return false
  if (id && sig && verifyClick(home, id, url, sig)) return true
  return (await signInHosts()).some(h => new URL(h.origin).host === host)
}

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id')
  const url = req.nextUrl.searchParams.get('url') ?? ''
  const sig = req.nextUrl.searchParams.get('s')

  if (id) {
    query(
      `UPDATE email_campaigns_sent
       SET clicked_at = COALESCE(clicked_at, NOW()),
           opened_at  = COALESCE(opened_at, NOW())
       WHERE id = $1`,
      [id]
    ).catch(() => {})
  }

  const home = await storeBaseUrlAsync()
  return NextResponse.redirect((await mayFollow(home, id, url, sig)) ? url : home, 302)
}
