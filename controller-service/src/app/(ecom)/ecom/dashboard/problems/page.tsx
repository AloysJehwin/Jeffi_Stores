import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { ownerIncidents } from '@controller/lib/owner-support/incidents/owner-store'
import PageHeader from '../_components/PageHeader'
import ProblemsClient from './ProblemsClient'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('problems.title') }
}

/** The problems this owner told support about and that support tracks: their state, and a way to add details. */
export default async function ProblemsPage() {
  const { owner } = await loadOwnerContext()
  const t = await getTranslations('controller.ecom')
  const incidents = await ownerIncidents(owner.id).catch(() => null)
  return (
    <>
      <PageHeader eyebrow={t('problems.eyebrow')} title={t('problems.title')} description={t('problems.description')} />
      <ProblemsClient initial={incidents} />
    </>
  )
}
