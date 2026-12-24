import { notFound } from 'next/navigation'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { z } from 'zod'
import { getTranslations } from 'next-intl/server'
import { queryMany } from '@/lib/shared/db'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { getOfferById } from '@/lib/catalog/product-offers'
import type { AssignOption } from '@/components/admin/OffersProductPicker'
import OfferDetailClient from '../OfferDetailClient'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { draftsForView } from '@/lib/admin/draft-branches'
import { offerDrafts } from '@/lib/admin/offer-drafts'
import EntityDrafts from '@/components/admin/drafts/EntityDrafts'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { startOfferDraft } from './actions'
import { Pencil } from 'lucide-react'
import { phoneIcon } from '@/components/admin/kit/phone-icon'

export const dynamic = 'force-dynamic'

interface CategoryRow {
  id: string
  name: string
  parent_category_id: string | null
}

// Counts roll up active subcategories so each option matches what a bulk add by that category assigns.
function categoryOptions(rows: CategoryRow[], direct: Map<string, number>, allLabel: (name: string) => string): AssignOption[] {
  const ids = new Set(rows.map(r => r.id))
  const children = new Map<string | null, CategoryRow[]>()
  for (const row of rows) {
    const parent = row.parent_category_id && ids.has(row.parent_category_id) ? row.parent_category_id : null
    children.set(parent, [...(children.get(parent) ?? []), row])
  }

  const count = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 0
    seen.add(id)
    return (direct.get(id) ?? 0) + (children.get(id) ?? []).reduce((sum, c) => sum + count(c.id, seen), 0)
  }

  const options: AssignOption[] = []
  const walk = (node: CategoryRow, group: string, path: string[]) => {
    const n = count(node.id, new Set())
    if (n > 0) {
      const label = path.length ? path.join(' › ') : allLabel(node.name)
      options.push({ value: node.id, label: `${label} · ${n}`, group, name: node.name, count: n })
    }
    for (const child of children.get(node.id) ?? []) walk(child, group, [...path, child.name])
  }
  for (const root of children.get(null) ?? []) walk(root, root.name, [])
  return options
}

async function loadAssignOptions() {
  const t = await getTranslations('admin.commerce')
  const [categories, counts, brands] = await Promise.all([
    queryMany<CategoryRow>(`SELECT id, name, parent_category_id FROM categories WHERE is_active = true ORDER BY name`),
    queryMany<{ category_id: string; n: number }>(
      `SELECT category_id, count(*)::int AS n FROM products
        WHERE is_active = true AND category_id IS NOT NULL GROUP BY category_id`
    ),
    queryMany<{ id: string; name: string; n: number }>(
      `SELECT b.id, b.name, count(p.id)::int AS n
         FROM brands b JOIN products p ON p.brand_id = b.id AND p.is_active = true
        WHERE b.is_active = true
        GROUP BY b.id, b.name ORDER BY b.name`
    ),
  ])
  return {
    categories: categoryOptions(categories, new Map(counts.map(c => [c.category_id, c.n])), name => t('offers.allInCategory', { name })),
    brands: brands.map(b => ({ value: b.id, label: `${b.name} · ${b.n}`, name: b.name, count: b.n })),
  }
}

export default async function OfferDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) notFound()

  const offer = await getOfferById(id)
  if (!offer) notFound()

  // Read-only here: Edit opens the admin's own draft (or starts one); the open drafts are listed below.
  const me = (await getAdminSession())?.adminId ?? null
  const [host, options, drafts] = await Promise.all([getHost(), loadAssignOptions(), draftsForView(offerDrafts, id, me)])
  const back = '/admin/offers?tab=offers'
  const start = startOfferDraft.bind(null, id)
  const [t, tc] = await Promise.all([getTranslations('admin.commerce'), getTranslations('common')])
  return (
    <OfferDetailClient
      offer={offer}
      backHref={ap(back, host)}
      categoryOptions={options.categories}
      brandOptions={options.brands}
      draftCount={drafts.length}
      actions={
        <>
        <ShareMenu title={offer.title} task />
        <RequireWrite scope="coupons">
          <form action={start}>
            <input type="hidden" name="_back" value={back} />
            <button type="submit" title={drafts.some(d => d.authorId === me) ? t('offers.detail.editMyDraft') : tc('actions.edit')} className={`control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 ${phoneIcon}`}>
              <Pencil className="h-4 w-4" /> {drafts.some(d => d.authorId === me) ? t('offers.detail.editMyDraft') : tc('actions.edit')}
            </button>
          </form>
        </RequireWrite>
        </>
      }
      notices={drafts.length > 0 && (
        <RequireWrite scope="coupons">
          <EntityDrafts drafts={drafts} start={start} back={back} me={me} noun={t('offers.noun')} />
        </RequireWrite>
      )}
    />
  )
}
