export const dynamic = 'force-dynamic'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { sourceStatuses } from '@/lib/enquiries/connection'
import { enquirySwitches } from '@/lib/enquiries/notify'
import { isEnquirySource } from '@/lib/enquiries/sources'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import SourcesClient from './SourcesClient'

export default async function EnquirySourcesPage({ searchParams }: { searchParams: Promise<{ source?: string }> }) {
  const [{ source }, cookieStore, host] = await Promise.all([searchParams, cookies(), getHost()])
  const token = cookieStore.get(await adminCookieName())
  if (!token) redirect(ap('/admin/login', host))
  const session = await verifyToken(token.value).catch(() => null)
  const scopes = session?.scopes || []
  if (!session || !hasScope(session.role, scopes, 'enquiries:read')) redirect(ap('/admin/home', host))
  const [sources, notify] = await Promise.all([sourceStatuses(hasScope(session.role, scopes, 'enquiries:write')), enquirySwitches()])
  return <SourcesClient initial={sources} switches={notify} focus={isEnquirySource(source) ? source : null} />
}
