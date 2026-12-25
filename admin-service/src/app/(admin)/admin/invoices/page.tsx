import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import InvoicesTabs from './InvoicesTabs'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { getBusinessValues, getStoreIdentity } from '@/lib/catalog/site-controls'
import { getStoreRegion } from '@/lib/region/store-region-server'

export async function generateMetadata() {
  const { name } = await getStoreIdentity()
  const t = await getTranslations('admin.commerce')
  return { title: t('invoices.metaTitle', { name }) }
}

export default async function InvoicesPage() {
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())
  const host = await getHost()
  if (!token) redirect(ap('/admin/login', host))

  let session: any = null
  try {
    session = await verifyToken(token.value)
  } catch {
    redirect(ap('/admin/login', host))
  }

  if (!hasScope(session?.role || '', session?.scopes || [], 'invoices:read')) {
    redirect(ap('/admin/home', host))
  }

  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'invoices:write')
  // The state the server splits GST by: the form shows IGST to another one, as the saved invoice carries.
  const storeStateCode = (await getStoreRegion()).isIndia ? (await getBusinessValues()).businessStateCode : ''

  return (
    <div className="p-4 sm:p-6">
      <InvoicesTabs canWrite={canWrite} storeStateCode={storeStateCode} />
    </div>
  )
}
