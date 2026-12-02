import { redirect } from 'next/navigation'
import { controllerPageArea } from '@/lib/controller-auth/page'

export const dynamic = 'force-dynamic'

export default async function OutreachCallRedirect({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('outreach')
  const { id } = await params
  redirect(`/workflows/calls/${encodeURIComponent(id)}`)
}
