import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { DRAFT_RESOURCES, DRAFT_RESOURCE_TYPES, isDraftListSort, isDraftResourceType, listDrafts, viewerCounts } from '@jeffi/draft-locks'
import { normalizeDir } from '@jeffi/list-filters'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { query } from '@/lib/shared/db'
import { draftRequestsByKey } from '@/lib/admin/draft-requests'
import { draftPublishTarget, isToFinalise } from '@/lib/admin/draft-publish'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 50
const db = { query: (t: string, p?: unknown[]) => query(t, p as any[]) }

/** Drafts dashboard: ?scope=mine|all|unclaimed|every&type=a[,b]&page=&sort=&dir=, limited to the types the caller can read. */
export async function GET(req: NextRequest) {
  const admin = await authenticateAdmin(req, { passive: true })
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  const sp = req.nextUrl.searchParams
  const raw = sp.get('scope')
  const scope = raw === 'all' || raw === 'unclaimed' || raw === 'every' ? raw : 'mine'
  // One type or a comma list (a section whose Drafts tab covers several editors).
  const want = (sp.get('type') ?? '').split(',').filter(Boolean)
  if (want.some(t => !isDraftResourceType(t))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.draftLocks.invalidType') }, { status: 400 })
  }
  const readable = DRAFT_RESOURCE_TYPES.filter(t => hasScope(admin.role, admin.scopes, DRAFT_RESOURCES[t].readScope))
  const types = readable.filter(t => !want.length || want.includes(t))
  const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1)
  const sortKey = sp.get('sort')
  const sort = isDraftListSort(sortKey) ? { key: sortKey, dir: normalizeDir(sp.get('dir')) } : undefined
  const { rows, total } = await listDrafts(db, {
    scope,
    adminId: admin.adminId,
    types,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
    hasScope,
    sort,
  })
  const keys = rows.map(r => ({ type: r.resourceType, id: r.resourceId }))
  const [counts, requests] = await Promise.all([viewerCounts(db, keys), draftRequestsByKey(admin.adminId, keys)])
  const owner = isPlatformOwner(admin.role)
  return NextResponse.json({
    page,
    pageSize: PAGE_SIZE,
    total,
    types,
    typeOptions: readable.map(t => ({ value: t, label: DRAFT_RESOURCES[t].label })),
    items: rows.map(r => {
      const writeScope = DRAFT_RESOURCES[r.resourceType].writeScope
      const writer = hasScope(admin.role, admin.scopes, writeScope)
      const held = !!r.lock?.ownerId && r.lock.ownerCanEdit
      const isMine = !!r.lock?.ownerId && r.lock.ownerId === admin.adminId
      const publish = draftPublishTarget(r.resourceType, r.resourceId, r.ref)
      // Not a draft: nothing to claim, take over or discard; its page adds Finalise.
      if (isToFinalise(r.resourceType, r.ref))
        return { ...r, typeLabel: DRAFT_RESOURCES[r.resourceType].label, writeScope, viewers: 0, requests: { incoming: [], mine: null }, isMine: false,
          canEdit: false, canClaim: false, canTakeOver: false, canDiscard: false, publish: null, canPublish: false }
      return {
        ...r,
        typeLabel: DRAFT_RESOURCES[r.resourceType].label,
        writeScope,
        viewers: counts[`${r.resourceType}:${r.resourceId}`] ?? 0,
        requests: requests[`${r.resourceType}:${r.resourceId}`] ?? { incoming: [], mine: null },
        isMine,
        canEdit: writer && (isMine || !held),
        canClaim: writer && !held,
        canTakeOver: writer && owner && held && !isMine,
        // Same rule as getDraftLockState: holder, unclaimed / holder can no longer edit, or an owner role.
        canDiscard: writer && (isMine || !held || owner),
        publish,
        // Same rule as the old publish rows: not while someone else holds it.
        canPublish: writer && !!publish && (isMine || !held),
      }
    }),
  })
}
