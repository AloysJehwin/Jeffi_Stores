'use client'

import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Banner, api, inputCls } from '@/components/admin/channels/ui'
import { Sk } from '@/components/admin/kit/skeleton'

export interface ProductTag {
  productId: string
  name?: string | null
  imageUrl?: string | null
  x?: number
  y?: number
  slide?: number
}

interface Status {
  connected: boolean
  eligible: boolean
  reason: string | null
  catalogs: { id: string; name: string; shopName: string | null; productCount: number | null }[]
}
interface Found {
  productId: string
  name: string
  imageUrl: string | null
  retailerId: string | null
  reviewStatus: string | null
}

const MAX = 20

/** Tags products from the Instagram shop catalog on the post image (click the image to place the selected tag). Reels tag the product only. */
export default function ProductTagPicker({
  imageUrl,
  tags,
  onChange,
  reel = false,
}: {
  imageUrl?: string
  tags: ProductTag[]
  onChange: (tags: ProductTag[]) => void
  reel?: boolean
}) {
  const t = useTranslations('admin.marketing')
  const [status, setStatus] = useState<Status | null>(null)
  const [catalogId, setCatalogId] = useState('')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Found[]>([])
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    api<Status>('/api/admin/social/product-tags').then(r => {
      if (!r.ok) return setStatus({ connected: false, eligible: false, reason: r.data.error || t('socialPosts.productTags.checkFailed'), catalogs: [] })
      setStatus(r.data)
      if (r.data.catalogs?.length) setCatalogId(r.data.catalogs[0].id)
    })
  }, [t])

  useEffect(() => {
    if (!status?.eligible || !catalogId) return
    const id = ++seq.current
    setSearching(true)
    const timer = setTimeout(async () => {
      const r = await api<{ products: Found[] }>(`/api/admin/social/product-tags?catalogId=${encodeURIComponent(catalogId)}&q=${encodeURIComponent(q.trim())}`)
      if (id !== seq.current) return
      setSearching(false)
      if (!r.ok) return setError(r.data.error || t('socialPosts.productTags.searchFailed'))
      setError(null)
      setResults(r.data.products ?? [])
    }, 300)
    return () => clearTimeout(timer)
  }, [status, catalogId, q, t])

  if (!status) return <Sk className="h-16 rounded-lg" />
  if (!status.eligible) return <Banner ok={false}>{status.reason || t('socialPosts.productTags.unavailable')}</Banner>

  const add = (p: Found) => {
    if (tags.some(tag => tag.productId === p.productId) || tags.length >= MAX) return
    setSelected(p.productId)
    onChange([...tags, { productId: p.productId, name: p.name, imageUrl: p.imageUrl, x: 0.5, y: 0.5 }])
  }
  const remove = (id: string) => onChange(tags.filter(tag => tag.productId !== id))
  const place = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!selected) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    onChange(tags.map(tag => (tag.productId === selected ? { ...tag, x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) } : tag)))
  }

  return (
    <div className="space-y-3">
      {status.reason && <Banner ok={false}>{status.reason}</Banner>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AdminSelect
          sm
          value={catalogId}
          options={status.catalogs.map(c => ({ value: c.id, label: c.shopName ? `${c.name} (${c.shopName})` : c.name }))}
          onChange={setCatalogId}
        />
        <div className="relative">
          <Search className="absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground-muted" />
          <input className={`${inputCls} ps-8`} value={q} onChange={e => setQ(e.target.value)} placeholder={t('socialPosts.productTags.searchPlaceholder')} aria-label={t('socialPosts.productTags.searchLabel')} />
        </div>
      </div>
      {error && <p className="text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>}
      <div className="max-h-48 divide-y divide-border-default overflow-y-auto rounded-lg border border-border-default">
        {searching && !results.length ? (
          <Sk className="m-2 h-8" />
        ) : results.length ? (
          results.map(p => {
            const on = tags.some(tag => tag.productId === p.productId)
            return (
              <button
                key={p.productId}
                type="button"
                disabled={on || tags.length >= MAX}
                onClick={() => add(p)}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 max-md:min-h-11 text-start text-sm hover:bg-surface-secondary disabled:opacity-50"
              >
                {p.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.imageUrl} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                )}
                <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
                {p.reviewStatus && p.reviewStatus !== 'approved' && <span className="shrink-0 text-xs text-amber-500">{p.reviewStatus}</span>}
                <span className="shrink-0 text-xs text-foreground-muted">{on ? t('socialPosts.productTags.tagged') : t('socialPosts.productTags.tag')}</span>
              </button>
            )
          })
        ) : (
          <p className="p-3 text-xs text-foreground-muted">{t('socialPosts.productTags.noneFound')}</p>
        )}
      </div>

      {!reel && imageUrl && tags.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-foreground-muted">{t('socialPosts.productTags.placeHint')}</p>
          <div className="relative inline-block max-w-full cursor-crosshair" onClick={place} data-testid="tag-canvas">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt={t('socialPosts.insights.post')} className="block max-h-80 max-w-full rounded-lg border border-border-default" draggable={false} />
            {tags.map((tag, i) => (
              <span
                key={tag.productId}
                className={`absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-[10px] font-semibold text-white shadow ${selected === tag.productId ? 'bg-accent-500' : 'bg-black/70'}`}
                style={{ left: `${(tag.x ?? 0.5) * 100}%`, top: `${(tag.y ?? 0.5) * 100}%` }}
              >
                {i + 1}
              </span>
            ))}
          </div>
        </div>
      )}

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag, i) => (
            <span
              key={tag.productId}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${selected === tag.productId ? 'border-accent-500' : 'border-border-default'}`}
            >
              <button type="button" onClick={() => setSelected(tag.productId)} title={tag.name || undefined} className="max-w-[12rem] truncate">
                {reel ? '' : `${i + 1}. `}
                {tag.name || tag.productId}
              </button>
              <button type="button" onClick={() => remove(tag.productId)} aria-label={t('socialPosts.productTags.remove', { name: tag.name || tag.productId })}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Read-only list of the product tags on a published post, fetched from Instagram. */
export function PublishedTags({ postId }: { postId: string }) {
  const t = useTranslations('admin.marketing')
  const [tags, setTags] = useState<{ productId: string; name: string | null; price: string | null; reviewStatus: string | null }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    api<{ tags: { productId: string; name: string | null; price: string | null; reviewStatus: string | null }[] }>(`/api/admin/social/product-tags?postId=${postId}`).then(r =>
      r.ok ? setTags(r.data.tags ?? []) : setError(r.data.error || t('socialPosts.productTags.loadFailed'))
    )
  }, [postId, t])
  if (error) return <p className="text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>
  if (!tags) return <Sk className="h-6 w-40" />
  if (!tags.length) return <p className="text-xs text-foreground-muted">{t('socialPosts.productTags.none')}</p>
  return (
    <ul className="space-y-0.5 text-xs [overflow-wrap:anywhere]">
      {tags.map(tag => (
        <li key={tag.productId}>
          {tag.name || tag.productId}
          {tag.price ? ` - ${tag.price}` : ''}
          {tag.reviewStatus && tag.reviewStatus !== 'approved' ? ` (${tag.reviewStatus})` : ''}
        </li>
      ))}
    </ul>
  )
}
