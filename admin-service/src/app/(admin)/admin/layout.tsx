import type { Metadata } from 'next'
import AdminLayoutBase, { generateMetadata as baseMetadata } from '@/app-shell/admin/AdminLayout'
import AdminSwRegister from '@/components/admin/pwa/AdminSwRegister'
import AdminOpenHandoff from '@/components/admin/pwa/AdminOpenHandoff'
import { ADMIN_PWA_PATHS, ADMIN_PWA_THEME } from '@/lib/admin/pwa'
import { getStoreIdentity } from '@/lib/catalog/site-controls'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [base, { name }] = await Promise.all([baseMetadata(), getStoreIdentity()])
  return {
    ...base,
    icons: { ...(base.icons as object), apple: ADMIN_PWA_PATHS.icon('192') },
    appleWebApp: { capable: true, title: name, statusBarStyle: 'default' },
  }
}

export const viewport = { themeColor: ADMIN_PWA_THEME }

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* Next's metadata.manifest cannot set crossorigin; the manifest sits behind the client-certificate gate. */}
      <link rel="manifest" href={ADMIN_PWA_PATHS.manifest} crossOrigin="use-credentials" />
      <AdminSwRegister />
      <AdminOpenHandoff />
      <AdminLayoutBase>{children}</AdminLayoutBase>
    </>
  )
}
