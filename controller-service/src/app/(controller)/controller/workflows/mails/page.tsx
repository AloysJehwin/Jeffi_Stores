import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { PageBody } from '@/components/admin/kit'
import { controllerPageArea } from '@/lib/controller-auth/page'
import MailsClient from './MailsClient'

export const dynamic = 'force-dynamic'

export default async function MailsPage() {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  return (
    <PageBody>
      <MailsClient />
    </PageBody>
  )
}
