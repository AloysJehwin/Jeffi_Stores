import { headers } from 'next/headers'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { notFound, redirect } from 'next/navigation'
import { BackLink, PageBody } from '@/components/admin/kit'
import { BASE } from '../../shared'
import ContactDetailClient from '../../ContactDetailClient'

export const dynamic = 'force-dynamic'

export default async function OutreachContactPage({ params }: { params: Promise<{ id: string }> }) {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const { id } = await params
  return (
    <PageBody>
      <BackLink href={`${BASE}?tab=contacts`} label="Contacts" />
      <ContactDetailClient contactId={id} />
    </PageBody>
  )
}
