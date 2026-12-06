import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import PageHeader from '../_components/PageHeader'
import AccountClient from './AccountClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('account.title') }
}

export default async function AccountPage() {
  const { owner } = await loadOwnerContext()
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('account.eyebrow')} title={t('account.title')} description={t('account.description')} />
      <AccountClient email={owner.email} emailVerified={!!owner.email_verified_at} phone={owner.phone ?? null} phoneVerified={!!owner.phone_verified_at} />
    </>
  )
}
