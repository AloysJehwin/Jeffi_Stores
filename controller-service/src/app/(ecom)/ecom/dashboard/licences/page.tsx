import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireIndia, requireStore } from '@controller/lib/ecom/require-store'
import { getKyc } from '@/lib/tenant-registry'
import { categoryList, complianceStanding, todayIst } from '@controller/lib/catalog/compliance'
import { listComplianceDocuments } from '@controller/lib/catalog/compliance-docs'
import PageHeader from '../_components/PageHeader'
import { Badge } from '../../onboard/ui'
import LicencesClient from './LicencesClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('licences.metaTitle') }
}

// i18n-keys: controller.ecom.licences.standing.*
const STANDING = { action: 'red', review: 'peach', ok: 'sage' } as const

const iso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null)

export default async function LicencesPage() {
  const { tenant } = await loadOwnerContext()
  requireStore(tenant)
  await requireIndia(tenant)
  const [docs, kyc] = await Promise.all([listComplianceDocuments(tenant.id).catch(() => []), getKyc(tenant.id).catch(() => null)])
  // Dates are compared in IST on the server, so the page and the reminders agree.
  const today = todayIst()
  const standing = complianceStanding(docs, today)
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader
        eyebrow={t('licences.eyebrow')}
        title={t('licences.title')}
        description={t('licences.description')}
        actions={standing && <Badge tone={STANDING[standing]}>{t(`licences.standing.${standing}`)}</Badge>}
      />
      <LicencesClient
        tenantId={tenant.id}
        today={today}
        selling={categoryList(kyc?.product_categories)}
        documents={docs.map(d => ({
          id: d.id,
          docType: d.doc_type,
          category: d.category,
          number: d.doc_number,
          expiresOn: d.expires_on,
          status: d.status,
          note: d.review_note,
          reviewedAt: iso(d.reviewed_at),
          sentAt: iso(d.created_at) ?? '',
        }))}
      />
    </>
  )
}
