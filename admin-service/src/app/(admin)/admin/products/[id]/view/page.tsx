import { recordId } from '@/lib/admin/record-id'
import { cookies } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import ProductViewClient from './ProductViewClient'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { heldDraftForView } from '@/lib/admin/draft-locks'
import { draftsForProduct } from '@/lib/catalog/product-draft-id'
import EntityDrafts from '@/components/admin/drafts/EntityDrafts'
import { openProductDraft } from './actions'

export const dynamic = 'force-dynamic'

export default async function ProductViewPage({ params }: { params: Promise<{ id: string }> }) {
  const id = recordId((await params).id)
  const t = await getTranslations('admin.commerce')
  const host = await getHost()
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())
  if (!token) redirect(ap('/admin/login', host))

  let hasInventory = false
  let me: string | null = null
  let canWrite = false
  try {
    const payload = await verifyToken(token.value)
    me = (payload as { adminId?: string } | null)?.adminId ?? null
    canWrite = hasScope(payload?.role ?? '', payload?.scopes ?? [], 'products:write')
    const { hasPlanScope } = await import('@/lib/auth/plan-gate')
    hasInventory = await hasPlanScope(payload?.role ?? '', payload?.scopes ?? [], 'inventory:read')
  } catch {
    redirect(ap('/admin/login', host))
  }

  // heldDraft covers a never-published product (its own create-draft); edit drafts list below.
  const [held, drafts] = await Promise.all([
    canWrite ? heldDraftForView('product', id, `/admin/products/${id}/edit`, `/admin/products/${id}`) : null,
    canWrite ? draftsForProduct(id, me) : [],
  ])
  // Drafts are edit surfaces: a read-only member sees neither the panel nor a link into someone's draft.
  const panel =
    drafts.length > 0 ? (
      <EntityDrafts drafts={drafts} start={openProductDraft.bind(null, id)} back={`/admin/products/${id}`} me={me} noun={t('products.drafts.entity')} />
    ) : null
  return <ProductViewClient id={id} hasInventory={hasInventory} heldDraft={held} draftsPanel={panel} />
}
