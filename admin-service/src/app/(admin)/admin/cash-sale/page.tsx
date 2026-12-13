import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import CashSaleTabs from './CashSaleTabs'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { getStoreIdentity } from '@/lib/catalog/site-controls'

export async function generateMetadata() {
  const { name } = await getStoreIdentity()
  const t = await getTranslations('admin.commerce')
  return { title: t('cashSale.metaTitle', { name }) }
}

export default async function CashSalePage() {
  const host = await getHost()
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())
  if (!token) redirect(ap('/admin/login', host))

  let session: any = null
  try {
    session = await verifyToken(token.value)
  } catch {
    redirect(ap('/admin/login', host))
  }

  if (!hasScope(session?.role || '', session?.scopes || [], 'invoices:read')) {
    redirect(ap('/admin/dashboard', host))
  }

  return (
    <div className="p-4 sm:p-6">
      <CashSaleTabs canWrite={hasScope(session?.role || '', session?.scopes || [], 'invoices:write')} />
    </div>
  )
}
