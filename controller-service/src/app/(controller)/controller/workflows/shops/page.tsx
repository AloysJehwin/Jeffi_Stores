import { headers } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { Mail, Store } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { shopRegions } from '@controller/lib/outreach/shops/store'
import { BASE } from '../shared'
import ShopsClient from './ShopsClient'

export const dynamic = 'force-dynamic'

const linkCls = `inline-flex h-control items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary ${phoneIcon}`

export default async function ShopsPage() {
  const h = await headers()
  if (h.get('x-tenant-id')) notFound()
  await controllerPageArea('outreach')
  const t = await getTranslations('controller.console')
  // Without them the list only has no filter by state.
  const states = await shopRegions().catch(() => [])
  return (
    <PageBody>
      <PageHeader
        title={t('outreach.shops.title')}
        description={t('outreach.shops.description')}
        back={{ href: `${BASE}?tab=lists`, label: t('outreach.shops.back') }}
        actions={
          <>
            <Link href={`${BASE}/previews`} aria-label={t('outreach.previews.title')} className={linkCls}>
              <Store className="h-4 w-4 md:hidden" />
              {t('outreach.previews.title')}
            </Link>
            <Link href={`${BASE}/mails`} aria-label={t('outreach.mails.title')} className={linkCls}>
              <Mail className="h-4 w-4 md:hidden" />
              {t('outreach.mails.title')}
            </Link>
          </>
        }
      />
      <ShopsClient states={states} />
    </PageBody>
  )
}
