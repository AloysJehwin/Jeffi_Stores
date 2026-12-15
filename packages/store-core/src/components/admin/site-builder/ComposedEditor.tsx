'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Block, PageRef } from '@jeffi/site-blocks'
import { api } from '@/components/admin/kit/core'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { INPUT_CLASS } from '@/components/admin/homepage/editors/fields'
import { cleanTree, updateNode, walkTree, type ComposedNode } from '@/lib/site/composed'

type Translator = ReturnType<typeof useTranslations>

/** What a data part shows, in words. */
// i18n-keys: admin.core.siteBuilder.composed.sort.*
const DATA_LABEL: Record<string, (t: Translator, n: any) => string> = {
  products: (t, n) => {
    const filter = [
      n.query.category && t('siteBuilder.composed.data.inCategory', { name: n.query.category }),
      n.query.brand && t('siteBuilder.composed.data.byBrand', { name: n.query.brand }),
      n.query.search && t('siteBuilder.composed.data.matching', { search: n.query.search }),
      n.query.onSale && t('siteBuilder.composed.data.onSale'),
      n.query.slugs?.length && t('siteBuilder.composed.data.picked', { count: n.query.slugs.length }),
    ].filter(Boolean).join(', ') || t('siteBuilder.composed.data.all')
    return t('siteBuilder.composed.data.products', { filter, sort: t(`siteBuilder.composed.sort.${n.query.sort}`), limit: n.query.limit })
  },
  categories: (t, n) =>
    t('siteBuilder.composed.data.categories', {
      filter: n.query.slugs?.length ? n.query.slugs.join(', ') : n.query.parent ? t('siteBuilder.composed.data.under', { name: n.query.parent }) : t('siteBuilder.composed.data.topLevel'),
      limit: n.query.limit,
    }),
  brands: (t, n) =>
    t('siteBuilder.composed.data.brands', {
      filter: n.query.slugs?.length ? n.query.slugs.join(', ') : n.query.featured ? t('siteBuilder.composed.data.featured') : t('siteBuilder.composed.data.all'),
      limit: n.query.limit,
    }),
  review: (t, n) =>
    n.query.productSlug
      ? t('siteBuilder.composed.data.reviewsFor', { rating: n.query.minRating, product: n.query.productSlug, limit: n.query.limit })
      : t('siteBuilder.composed.data.reviews', { rating: n.query.minRating, limit: n.query.limit }),
  offers: (t, n) => t('siteBuilder.composed.data.offers', { limit: n.query.limit }),
}

/**
 * A composed block in the inspector: its words, links and pictures to edit in place, what each data part shows (the
 * AI changes those), and "Save to my blocks" for reuse on other pages.
 */
export default function ComposedEditor({
  block,
  pageRef,
  onChange,
  onSaved,
}: {
  block: Block
  pageRef: Pick<PageRef, 'audience' | 'surface' | 'page'>
  onChange: (next: Block) => void
  onSaved?: () => void
}) {
  const t = useTranslations('admin.core')
  const canWrite = useCanWrite('settings:write')
  const { showToast } = useToast()
  const [saving, setSaving] = useState(false)
  // The raw tree while editing (a field cleared mid-typing must not vanish); it is cleaned when saved and rendered.
  const raw = block.props.tree
  const tree = raw && typeof raw === 'object' && (raw as ComposedNode).kind ? (raw as ComposedNode) : cleanTree(raw).tree
  if (!tree) return <p className="text-sm text-foreground-muted">{t('siteBuilder.composed.empty')}</p>

  const set = (path: string, patch: Record<string, unknown>) =>
    onChange({ ...block, props: { ...block.props, tree: updateNode(tree, path, n => ({ ...n, ...patch }) as ComposedNode) } })

  const rows: { path: string; node: ComposedNode }[] = []
  walkTree(tree, (node, path) => rows.push({ path, node }))
  const field = (path: string, label: string, key: string, value: string, multiline = false) => (
    <label key={`${path}:${key}`} className="block space-y-1">
      <span className="block text-xs text-foreground-muted">{label}</span>
      {multiline ? (
        <textarea className={`${INPUT_CLASS} min-h-20`} disabled={!canWrite} value={value} onChange={e => set(path, { [key]: e.target.value })} />
      ) : (
        <input className={INPUT_CLASS} disabled={!canWrite} value={value} onChange={e => set(path, { [key]: e.target.value })} />
      )}
    </label>
  )

  async function save() {
    setSaving(true)
    const id = crypto.randomUUID()
    const { ok, data } = await api<{ error?: string }>('/api/admin/site-builder/templates', {
      method: 'POST',
      json: {
        name: String(block.props.label || 'Custom block').slice(0, 120),
        kind: 'block',
        pages: [{ audience: pageRef.audience, surface: pageRef.surface, page: pageRef.page, doc: { blocks: { [id]: { ...block, id } }, order: [id] } }],
      },
    })
    setSaving(false)
    if (ok) onSaved?.()
    showToast(ok ? t('siteBuilder.composed.saved') : data.error || t('siteBuilder.composed.saveFailed'), ok ? 'success' : 'error')
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border-default p-3 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.wordsLinksPictures')}</p>
        {rows.map(({ path, node: n }) => {
          switch (n.kind) {
            case 'heading':
              return field(path, t('siteBuilder.composed.heading', { level: n.level }), 'text', n.text)
            case 'text':
              return field(path, t('siteBuilder.composed.text'), 'text', n.text, true)
            case 'button':
              return (
                <div key={path} className="grid grid-cols-2 gap-2">
                  {field(path, t('siteBuilder.composed.button'), 'label', n.label)}
                  {field(path, t('siteBuilder.composed.link'), 'href', n.href)}
                </div>
              )
            case 'badge':
              return field(path, t('siteBuilder.composed.badge'), 'text', n.text)
            case 'image':
              return field(path, t('siteBuilder.composed.imageUrl'), 'src', n.src)
            case 'countdown':
              return field(path, t('siteBuilder.composed.countdownEnds'), 'endsAt', n.endsAt)
            case 'marquee':
              return (
                <label key={path} className="block space-y-1">
                  <span className="block text-xs text-foreground-muted">{t('siteBuilder.composed.scrollingText')}</span>
                  <textarea className={`${INPUT_CLASS} min-h-20`} disabled={!canWrite} value={n.items.join('\n')} onChange={e => set(path, { items: e.target.value.split('\n').filter(Boolean).slice(0, 12) })} />
                </label>
              )
            default:
              return null
          }
        })}
      </div>
      {rows.some(r => DATA_LABEL[r.node.kind]) && (
        <div className="rounded-lg border border-border-default p-3 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.composed.liveTitle')}</p>
          {rows
            .filter(r => DATA_LABEL[r.node.kind])
            .map(r => (
              <p key={r.path} className="text-xs text-foreground-secondary">
                {DATA_LABEL[r.node.kind](t, r.node)}
              </p>
            ))}
          <p className="text-[11px] text-foreground-muted">{t('siteBuilder.composed.liveNote')}</p>
        </div>
      )}
      {canWrite && (
        <button type="button" disabled={saving} onClick={save} className="inline-flex items-center gap-1.5 px-3 h-control whitespace-nowrap text-sm font-medium rounded-lg border border-border-default text-foreground disabled:opacity-50">
          {saving ? t('siteBuilder.composed.saving') : t('siteBuilder.composed.save')}
        </button>
      )}
    </div>
  )
}
