import { redirect } from 'next/navigation'
import { controllerPageArea } from '@/lib/controller-auth/page'

export const dynamic = 'force-dynamic'

export default async function OutreachWorkflowRedirect({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ [k: string]: string | undefined }> }) {
  await controllerPageArea('outreach')
  const { id } = await params
  const sp = await searchParams
  const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (v === undefined ? [] : [[k, v]]))).toString()
  redirect(`/workflows/${encodeURIComponent(id)}${q ? `?${q}` : ''}`)
}
