import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { parsePeriod } from '@/lib/overview/period'
import { controllerViewer } from '@controller/lib/auth/controller-viewer'
import { HEADER_ICON } from '../_components/overview/header'
import { OverviewBody } from '../_components/overview/OverviewBody'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function ControllerOverviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const viewer = await controllerViewer()
  if (!viewer) notFound()
  const sp = await searchParams
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader title={t('nav.overview')} media={HEADER_ICON} description={t('overview.welcome', { name: viewer.name })} />
      <OverviewBody period={parsePeriod(one(sp.from), one(sp.to))} />
    </PageBody>
  )
}
