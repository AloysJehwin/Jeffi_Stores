import { getTranslations } from 'next-intl/server'
import { primaryBtn } from '../onboard/ui'
import Link from '../EcomLink'
import PageHeader from './_components/PageHeader'

/** A dashboard address that leads nowhere: the menu stays, so the owner is not put out of their dashboard. */
export default async function DashboardNotFound() {
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader title={t('notFound.title')} description={t('notFound.inside')} />
      <Link href="/dashboard" className={primaryBtn}>
        {t('claim.toDashboard')}
      </Link>
    </>
  )
}
