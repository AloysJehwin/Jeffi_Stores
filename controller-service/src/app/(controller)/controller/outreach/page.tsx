import { redirect } from 'next/navigation'
import { controllerPageArea } from '@/lib/controller-auth/page'

export const dynamic = 'force-dynamic'

// The section is Workflows now; old links keep their tab (Program became Executions).
export default async function OutreachRedirect({ searchParams }: { searchParams: Promise<{ [k: string]: string | undefined }> }) {
  await controllerPageArea('outreach')
  const sp = await searchParams
  const tab = sp.tab === 'program' ? 'executions' : sp.tab
  const rest = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (k === 'tab' || v === undefined ? [] : [[k, v]])))
  if (tab && tab !== 'workflows') rest.set('tab', tab)
  const q = rest.toString()
  redirect(`/workflows${q ? `?${q}` : ''}`)
}
