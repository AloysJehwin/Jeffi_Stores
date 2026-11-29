import { notFound } from 'next/navigation'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { parsePeriod } from '@/lib/overview/period'
import { controllerViewer } from '@controller/lib/auth/controller-viewer'
import { DESCRIPTION, HEADER_ICON } from '../_components/overview/header'
import { OverviewBody } from '../_components/overview/OverviewBody'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function ControllerOverviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const viewer = await controllerViewer()
  if (!viewer) notFound()
  const sp = await searchParams
  return (
    <PageBody>
      <PageHeader title="Overview" media={HEADER_ICON} description={`Welcome back, ${viewer.name}. ${DESCRIPTION}`} />
      <OverviewBody period={parsePeriod(one(sp.from), one(sp.to))} />
    </PageBody>
  )
}
