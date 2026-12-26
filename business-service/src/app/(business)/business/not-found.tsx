import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import NotFoundView from '@/components/visitor/site/code/parts/utility/NotFoundView'
import { getHost } from '@/lib/tenancy/get-host'
import { bp } from '@/lib/shared/business-path'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.notFound')
  return { title: t('pageTitle') }
}

/** An unknown address, or a product or category that is gone: the shop's not-found page with the portal's own links. */
export default async function BusinessNotFound() {
  const host = await getHost()
  return <NotFoundView to={path => bp(path === '/' ? '/business' : `/business${path}`, host)} />
}
