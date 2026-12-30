// How a draft is published from the drafts list, by type. Null: it is finished in its own editor
// (sent, placed, paid, launched), and the row says so (drafts.table.finish.*).

import type { DraftResourceType } from '@jeffi/draft-locks'

export interface DraftPublishTarget {
  path: string
  method: 'POST' | 'PATCH'
  body?: Record<string, unknown>
}

// Catalog types: an edit draft publishes its branch; a never-published entity (ref = its own id) is activated.
const CATALOG: Partial<Record<DraftResourceType, string>> = {
  product: 'products',
  brand: 'brands',
  category: 'categories',
  coupon: 'coupons',
  review_form: 'review-forms',
}
const BRANCH: Partial<Record<DraftResourceType, string>> = { supplier: 'suppliers', offer: 'product-offers' }

/** `ref` is the list row's ref: the edited entity for branch drafts, the campaign kind for campaigns. */
export function draftPublishTarget(type: DraftResourceType, id: string, ref: string | null): DraftPublishTarget | null {
  const catalog = CATALOG[type]
  if (catalog) {
    if (ref && ref !== id) return { path: `/api/admin/${catalog}/${ref}/publish?draft=${id}`, method: 'POST' }
    if (type === 'product') return { path: `/api/admin/products/${id}/publish`, method: 'POST' }
    return { path: `/api/admin/${catalog}/${id}`, method: 'PATCH', body: { is_draft: false, is_active: true } }
  }
  const branch = BRANCH[type]
  if (branch) return ref ? { path: `/api/admin/${branch}/${ref}/publish?draft=${id}`, method: 'POST' } : null
  // A broadcast is sent, not published.
  if (type === 'campaign') return ref && ref !== 'broadcast' ? { path: `/api/admin/campaigns/${encodeURIComponent(ref)}/publish`, method: 'POST' } : null
  if (type === 'homepage') return { path: `/api/admin/homepage-draft/publish?draft=${id}`, method: 'POST' }
  return null
}

/** A never-published entity: publishing makes it live, discarding deletes it. */
export const isNewEntityDraft = (type: string, id: string, ref: string | null) => type in CATALOG && (!ref || ref === id)

/** An order waiting for its invoice (not a draft): listed with the invoice drafts, finalised from its page, never held. */
export const isToFinalise = (type: string, ref: string | null | undefined) => type === 'invoice' && ref === 'finalise'
