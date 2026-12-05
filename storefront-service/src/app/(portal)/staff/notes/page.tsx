import { cookies } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { verifyStaffToken, STAFF_COOKIE } from '@/lib/auth/staff-session'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import PortalShell from '@/components/portal/PortalShell'
import PortalSignIn from '@/components/portal/PortalSignIn'
import PortalSignOutButton from '@/components/portal/PortalSignOutButton'
import { STAFF_NOTES } from '@/lib/tenancy/portal-config'
import StaffNotesEntry from './_components/StaffNotesEntry'

export const dynamic = 'force-dynamic'

export default async function StaffNotesPage() {
  const tenantId = await resolveTenantId()
  const session = await verifyStaffToken((await cookies()).get(STAFF_COOKIE)?.value)
  const valid = !!session && (session.tenantId ?? null) === (tenantId ?? null)
  // STAFF_NOTES supplies the routes; the words come from the catalog.
  const t = await getTranslations('portal')
  const name = t('staffApp.name')

  if (!valid) {
    const signIn = {
      ...STAFF_NOTES.signIn,
      heading: name,
      description: t('staffSignIn.description'),
      emailHint: t('staffSignIn.emailHint'),
    }
    const brand = {
      badge: name,
      heading: t('staffBrand.heading'),
      points: [t('staffBrand.photos'), t('staffBrand.voice'), t('staffBrand.link'), t('staffBrand.profile')],
      footnote: t('staffBrand.footnote'),
      mobileIntro: t('staffBrand.mobileIntro'),
    }
    return (
      <PortalShell
        navTitle={name}
        homeHref={STAFF_NOTES.homeHref}
        brand={brand}
        contentWidth="max-w-sm"
        hideNav
      >
        <PortalSignIn config={{ ...STAFF_NOTES, signIn }} />
      </PortalShell>
    )
  }
  return (
    <PortalShell
      navTitle={name}
      homeHref={STAFF_NOTES.homeHref}
      navRight={
        <PortalSignOutButton
          endpoint={STAFF_NOTES.auth.logout}
          homeHref={STAFF_NOTES.homeHref}
          label={t('staffNotes.signOut')}
        />
      }
      contentWidth="max-w-6xl"
    >
      <StaffNotesEntry staff={{ email: session!.email, name: session!.name }} />
    </PortalShell>
  )
}
