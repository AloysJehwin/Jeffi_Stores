import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit'
import GlossaryEditor from '@/components/admin/translations/GlossaryEditor'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'

export const dynamic = 'force-dynamic'

// The catalog's attribute terms in every store language (products:read, like the rest of /admin/products).
export default async function GlossaryPage() {
  const [t, tc, host] = await Promise.all([getTranslations('admin.content.glossary'), getTranslations('admin.commerce'), getHost()])
  return (
    <PageBody>
      <PageHeader back={{ href: ap('/admin/products', host), label: tc('products.page.title') }} title={t('title')} description={t('description')} />
      <GlossaryEditor />
    </PageBody>
  )
}
