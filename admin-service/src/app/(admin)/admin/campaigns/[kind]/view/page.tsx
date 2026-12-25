import { getTranslations } from 'next-intl/server'
import { BackLink } from '@/components/admin/kit'
import CampaignViewClient from './CampaignViewClient'
import RecordTabs from '@/components/admin/translations/RecordTabs'
import TranslationsPanel from '@/components/admin/translations/TranslationsPanel'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { queryOne } from '@/lib/shared/db'
import { campaignLockId, heldDraftForView } from '@/lib/admin/draft-locks'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function CampaignViewPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params
  const t = await getTranslations('admin.customers')
  const host = await getHost()
  // Non-empty fields = a pending draft. Empty marker rows (from the API GET) don't count.
  const draft = await queryOne<{ fields: Record<string, unknown> | null }>(
    `SELECT fields FROM campaign_drafts WHERE kind = $1`,
    [kind]
  )
  const hasDraft = !!draft && draft.fields != null && Object.keys(draft.fields || {}).length > 0
  const lockId = hasDraft ? await campaignLockId(kind) : null
  const held = lockId ? await heldDraftForView('campaign', lockId, `/admin/campaigns/${kind}/edit`) : null
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <BackLink href={ap('/admin/campaigns', host)} label={t('campaigns.page.title')} />
      <RecordTabs translations={<TranslationsPanel entity="campaign" id={kind} />}>
        <CampaignViewClient kind={kind} hasDraftInitial={hasDraft} heldDraft={held} />
      </RecordTabs>
    </div>
  )
}
