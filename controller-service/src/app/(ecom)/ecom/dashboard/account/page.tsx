import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import PageHeader from '../_components/PageHeader'
import AccountClient from './AccountClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Sign-in details' }

export default async function AccountPage() {
  const { owner } = await loadOwnerContext()
  return (
    <>
      <PageHeader eyebrow="Account" title="Sign-in details" description="The phone and email you sign in with. Verify both so either one can get you back in." />
      <AccountClient email={owner.email} emailVerified={!!owner.email_verified_at} phone={owner.phone ?? null} phoneVerified={!!owner.phone_verified_at} />
    </>
  )
}
