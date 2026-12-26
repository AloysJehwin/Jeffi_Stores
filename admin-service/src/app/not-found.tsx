import { getTranslations } from 'next-intl/server'
import AdminLayoutBase from '@/app-shell/admin/AdminLayout'
import { getHost } from '@/lib/tenancy/get-host'
import { ap } from '@/lib/shared/admin-path'

// Any address of the admin that is not a page, and every notFound(): said in the viewer's language, with the way home.
// Next draws it outside the admin's layout, so it brings the admin's menu itself (none when signed out).
export default async function NotFound() {
  const [t, ta, host] = await Promise.all([getTranslations('storefront.notFound'), getTranslations('admin.core'), getHost()])
  return (
    <AdminLayoutBase>
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 px-4 text-center">
        <h1 className="text-xl font-semibold text-foreground">{t('pageTitle')}</h1>
        <p className="text-sm text-foreground-muted">{t('pageBody')}</p>
        <a
          href={ap('/admin/home', host)}
          className="mt-4 px-4 py-2 bg-accent-500 text-white rounded-lg text-sm font-medium hover:bg-accent-600 transition-colors max-md:inline-flex max-md:items-center max-md:min-h-control"
        >
          {ta('access.backToHome')}
        </a>
      </div>
    </AdminLayoutBase>
  )
}
