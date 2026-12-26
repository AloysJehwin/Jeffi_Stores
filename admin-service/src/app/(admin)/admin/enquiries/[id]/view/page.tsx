export const dynamic = 'force-dynamic'

import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { recordId } from '@/lib/admin/record-id'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { enquiryPeople } from '@/lib/enquiries/change'
import { enquiryDetail } from '@/lib/enquiries/detail'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import EnquiryDetailClient from '../EnquiryDetailClient'

export default async function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const id = recordId((await params).id)
  const token = (await cookies()).get(await adminCookieName())
  const host = await getHost()
  if (!token) redirect(ap('/admin/login', host))
  const session = await verifyToken(token.value).catch(() => null)
  const scopes = session?.scopes || []
  if (!session || !hasScope(session.role, scopes, 'enquiries:read')) redirect(ap('/admin/home', host))
  const [enquiry, people] = await Promise.all([enquiryDetail(id, { role: session.role, scopes }), enquiryPeople()])
  if (!enquiry) notFound()
  // As the API hands it over: times as text.
  return <EnquiryDetailClient initial={JSON.parse(JSON.stringify(enquiry))} people={people} me={session.adminId} />
}
