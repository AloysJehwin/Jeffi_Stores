import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import IntlProvider from '@/components/i18n/IntlProvider'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import { PageBody, PageHeader } from '@/components/admin/kit'
import AdminIntegrationsPopup from '@/components/admin/AdminIntegrationsPopup'
import SocialPostsClient from '@/components/admin/social/SocialPostsClient'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { metaOAuthInfo } from '@/lib/integrations/oauth'
import { missingMetaPermissions, readPendingPagePick } from '@/lib/social/meta-connect'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner'
import { ecomServices } from '@controller/lib/social/ecom-services'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// ecom's social posts: the admin panel's Social posts console on ecom's own accounts (ECOM_SOCIAL_OWNER), posting
// about its plans, apps and services. The /api/admin/social routes it calls key everything by that owner.
export default async function EcomSocialPage() {
  const session = await controllerPageArea('marketing')
  const canWrite = hasControllerScope(session, 'marketing:write')
  const t = await getTranslations('controller.marketing')

  const [services, socialAccounts, metaOAuth, pickPending, missingPermissions] = await Promise.all([
    ecomServices(),
    canWrite ? getTenantSocialAccounts(ECOM_SOCIAL_OWNER) : [],
    canWrite ? metaOAuthInfo('meta', ECOM_SOCIAL_OWNER) : undefined,
    canWrite ? readPendingPagePick(ECOM_SOCIAL_OWNER).then(p => !!p) : false,
    canWrite ? missingMetaPermissions(ECOM_SOCIAL_OWNER).catch(() => []) : [],
  ])

  // The shell's 'administrator' role passes every scope check; the console reads the member's marketing access instead.
  const scopes = canWrite ? ['social:write', 'social:approve', 'catalog_enrichment:write', 'meta_ads:read', 'meta_ads_campaigns:write', 'google_ads_campaigns:write'] : ['social:read']

  return (
    <IntlProvider namespaces={['controller.console', 'controller.marketing', 'admin.marketing', 'admin.customers.ai', 'admin.core.integrations', 'admin.core.shell']}>
      <AdminScopesProvider role="" scopes={scopes}>
        <PageBody>
          <PageHeader
            title={t('social.title')}
            description={t('social.subtitle')}
            actions={
              canWrite && (
                <AdminIntegrationsPopup
                  scope="social"
                  integrations={[]}
                  socialAccounts={socialAccounts.flatMap(s =>
                    s.provider === 'facebook' || s.provider === 'instagram'
                      ? [{ provider: s.provider, page_name: s.page_name, page_id: s.page_id, status: s.status }]
                      : []
                  )}
                  oauth={{ meta: metaOAuth }}
                  meta={{ pickPending, missingPermissions }}
                />
              )
            }
          />
          <SocialPostsClient canWrite={canWrite} canApprove={canWrite} surface={{ kind: 'ecom', services }} />
        </PageBody>
      </AdminScopesProvider>
    </IntlProvider>
  )
}
