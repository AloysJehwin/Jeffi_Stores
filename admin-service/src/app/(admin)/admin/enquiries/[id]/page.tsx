import { permanentRedirect } from 'next/navigation'
import { recordId } from '@/lib/admin/record-id'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'

export const dynamic = 'force-dynamic'

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = recordId((await params).id)
  permanentRedirect(ap(`/admin/enquiries/${id}/view`, await getHost()))
}
