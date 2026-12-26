import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import QuotationsTabs from './QuotationsTabs'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { getBusinessValues, getStoreIdentity } from '@/lib/catalog/site-controls'
import { storeOrigin } from '@/lib/catalog/brand'
import { getStoreRegion } from '@/lib/region/store-region-server'

export async function generateMetadata() {
  const { name } = await getStoreIdentity()
  const t = await getTranslations('admin.commerce')
  return { title: t('quotations.metaTitle', { name }) }
}

export default async function QuotationsPage() {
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

  if (!hasScope(session?.role || '', session?.scopes || [], 'quotations:read')) {
    redirect(ap('/admin/home', host))
  }

  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'quotations:write')
  // A new quotation starts in the store's own state; abroad in none.
  const india = (await getStoreRegion()).isIndia
  const originState = india ? (await storeOrigin()).state : ''
  const storeStateCode = india ? (await getBusinessValues()).businessStateCode : ''

  return (
    <div className="p-4 sm:p-6">
      <QuotationsTabs canWrite={canWrite} originState={originState} storeStateCode={storeStateCode} />
    </div>
  )
}
