import { recordId } from '@/lib/admin/record-id'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import EditSupplierClient from './EditSupplierClient'
import { initialDraftLock } from '@/lib/admin/draft-locks'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { draftBehind, draftsOf, getDraftRow } from '@/lib/admin/draft-branches'
import { supplierDrafts } from '@/lib/admin/supplier-drafts'
import { supplierProductCount } from '@/lib/purchasing/supplier-products'
import DraftBehindBanner from '@/components/admin/drafts/DraftBehindBanner'

export const dynamic = 'force-dynamic'

export default async function EditSupplierPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ [key: string]: string | undefined }>
}) {
  const id = recordId((await params).id)
  const { draft, tab } = await searchParams
  const host = await getHost()
  const t = await getTranslations('admin.commerce')

  // Editing always goes through a draft (?draft=<id>): without one, open the admin's own draft,
  // else the view page lists the open drafts and starts a new one.
  let draftRow = draft ? await getDraftRow(supplierDrafts, draft) : null
  if (draftRow && draftRow.supplier_id !== id) draftRow = null
  if (!draftRow) {
    const session = await getAdminSession()
    const mine = session ? (await draftsOf(supplierDrafts, id)).find(d => d.authorId === session.adminId) : null
    const products = tab === 'products'
    redirect(ap(mine ? `/admin/suppliers/${id}/edit?draft=${mine.id}${products ? '&tab=products' : ''}` : `/admin/suppliers/${id}/view${products ? '?tab=products' : ''}`, host))
  }

  const draftId = draftRow.id as string
  const [initialLock, behind, siblings, productCount] = await Promise.all([
    initialDraftLock('supplier', draftId),
    draftBehind(supplierDrafts, draftId),
    draftsOf(supplierDrafts, id).then(d => d.length - 1),
    // Only the number on the tab.
    supplierProductCount(id).catch(() => undefined),
  ])

  return (
    <EditSupplierClient
      id={id}
      draftId={draftId}
      draftTitle={draftRow.title ?? null}
      initialLock={initialLock}
      productCount={productCount}
      notice={<DraftBehindBanner info={behind} siblings={siblings} noun={t('suppliers.drafts.entity')} />}
    />
  )
}
