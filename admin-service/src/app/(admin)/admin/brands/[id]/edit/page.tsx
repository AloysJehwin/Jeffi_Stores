import { recordId } from '@/lib/admin/record-id'
import { redirect, notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { queryOne } from '@/lib/shared/db'
import BrandForm from '@/components/admin/BrandForm'
import DraftConfirmModal from '@/components/admin/DraftConfirmModal'
import MobileEditBlock from '@/components/admin/MobileEditBlock'
import { Badge, FormPage, PageHeader } from '@/components/admin/kit'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { hasScope } from '@/lib/auth/scopes'
import { updateBrand } from './actions'
import { initialDraftLock } from '@/lib/admin/draft-locks'
import { draftBehind, draftsOf, getDraftRow } from '@/lib/admin/draft-branches'
import { brandDrafts } from '@/lib/catalog/brand-draft'
import { BRAND_PRODUCTS_SQL } from '@/lib/filters/entities/brands'
import DraftBehindBanner from '@/components/admin/drafts/DraftBehindBanner'
import MergeOnLoad from '@/components/admin/drafts/MergeOnLoad'
import RecordTabs from '@/components/admin/translations/RecordTabs'
import TranslationsPanel from '@/components/admin/translations/TranslationsPanel'

async function getBrand(id: string) {
  const data = await queryOne(`SELECT b.*, ${BRAND_PRODUCTS_SQL}::int AS on_sale FROM brands b WHERE b.id = $1`, [id])
  if (!data) throw new Error('Brand not found')
  return data
}

export default async function EditBrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ [key: string]: string | undefined }>
}) {
  const id = recordId((await params).id)
  const { back, draft, merge } = await searchParams
  const brand = await getBrand(id).catch(() => null)
  if (!brand) notFound()

  const host = await getHost()

  // Editing ALWAYS goes through a draft (?draft=<id>). Without one, open the admin's own draft; otherwise ask whether
  // to start one, as the lists do. Who may not write sees the brand's page.
  let draftRow = draft ? await getDraftRow(brandDrafts, draft) : null
  if (draftRow && draftRow.brand_id !== id) draftRow = null
  const isDraft = !!draftRow
  // A create-draft brand (is_draft = true) has no brand_drafts row and is edited in place.
  const isCreateDraft = !isDraft && !!(brand as { is_draft?: boolean }).is_draft
  const session = await getAdminSession()
  if (!isDraft && !isCreateDraft) {
    const mine = session ? (await draftsOf(brandDrafts, id)).find(d => d.authorId === session.adminId) : null
    if (mine) redirect(ap(`/admin/brands/${id}/edit?${new URLSearchParams({ ...(back ? { back } : {}), draft: mine.id })}`, host))
    if (!session || !hasScope(session.role, session.scopes, 'brands:write'))
      redirect(ap(`/admin/brands/${id}/view${back ? `?back=${encodeURIComponent(back)}` : ''}`, host))
    return <DraftConfirmModal entity="brands" productId={id} productName={brand.name} productSku={null} existingDraftId={null} backUrl={back} />
  }

  const brandForForm = draftRow?.fields ? { ...brand, ...draftRow.fields } : brand
  const lockId = isDraft ? (draftRow!.id as string) : id
  const [behind, siblings] = isDraft
    ? await Promise.all([draftBehind(brandDrafts, lockId), draftsOf(brandDrafts, id).then(d => d.length - 1)])
    : [null, 0]

  const hasReturns = hasScope(session?.role ?? '', session?.scopes ?? [], 'returns:read')

  const backUrl = back && back.startsWith('/admin/brands') ? back : '/admin/brands'

  const initialLock = await initialDraftLock('brand', lockId)
  const editHref = `/admin/brands/${id}/edit?draft=${lockId}`
  const t = await getTranslations('admin.commerce')

  return (
    <MobileEditBlock>
      <FormPage
        header={
          <PageHeader
            back={{ href: ap(backUrl, host), label: t('brands.title') }}
            title={isCreateDraft ? t('brands.edit.editDraftBrand') : isDraft ? (draftRow!.title ? t('categories.edit.editDraftNamed', { title: String(draftRow!.title) }) : t('categories.edit.editDraft')) : t('brands.actions.edit')}
            description={isDraft || isCreateDraft ? t('categories.edit.draftOnly') : t('brands.edit.updateInfo')}
            badges={(isDraft || isCreateDraft) && <Badge tone="amber">{t('brands.edit.draft')}</Badge>}
          />
        }
      >
        <RecordTabs translations={!isCreateDraft && <TranslationsPanel entity="brand" id={id} />}>
          {isDraft && merge === '1' && (
            <MergeOnLoad
              publishPath={`/api/admin/brands/${id}/publish?draft=${lockId}`}
              doneHref={ap('/admin/brands', host)}
              closeHref={ap(editHref, host)}
            />
          )}
          {isDraft && <DraftBehindBanner info={behind} siblings={siblings} noun={t('brands.drafts.entity')} />}
          <BrandForm
            initialLock={initialLock}
            lockId={lockId}
            brand={brandForForm}
            onSale={brand.is_active ? brand.on_sale : 0}
            action={updateBrand.bind(null, id, isDraft ? lockId : null)}
            backUrl={backUrl}
            isDraft={isDraft || isCreateDraft}
            hasReturns={hasReturns}
            discardAction={isDraft ? updateBrand.bind(null, id, lockId) : undefined}
          />
        </RecordTabs>
      </FormPage>
    </MobileEditBlock>
  )
}
