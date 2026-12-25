'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite, RequireWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import AdminImage from '@/components/admin/AdminImage'
import { Plus } from 'lucide-react'
import { DataTable, DraftLockBadge, StatusBadge, useListSort, type DataCol } from '@/components/admin/kit'
import type { DraftLockChip } from '@/lib/client/draft-lock-client'
import { OffersListLoading } from './OffersLoading'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { AddListCards, ListCards } from '@/components/admin/widgets/ListCards'

interface OfferListRow {
  id: string
  slug: string
  title: string
  image_url: string | null
  blurhash: string | null
  is_active: boolean
  product_count: number
  draft_lock?: DraftLockChip | null
}

export default function OffersListClient({ canWrite: canWriteProp }: { canWrite: boolean }) {
  const { showToast } = useToast()
  const router = useRouter()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const hasWriteScope = useCanWrite('coupons:write')
  const canWrite = canWriteProp && hasWriteScope
  const cardsOpener = useRef<(() => void) | null>(null)
  const [offers, setOffers] = useState<OfferListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [creating, setCreating] = useState(false)
  const { sort, dir } = useListSort()

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const qs = sort ? `?${new URLSearchParams({ sort, dir })}` : ''
      const res = await fetch(`/api/admin/product-offers${qs}`, { credentials: 'include' })
      if (!res.ok) throw new Error('failed')
      const d = await res.json()
      setOffers(d.offers || [])
    } catch {
      if (!quiet) showToast(t('offers.list.loadFailed'), 'error')
    } finally {
      if (!quiet) {
        setLoading(false)
        setLoaded(true)
      }
    }
  }, [showToast, sort, dir, t])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => {
    if (!loading) void load(true)
  })

  async function addOffer() {
    setCreating(true)
    try {
      const res = await fetch('/api/admin/product-offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: 'New offer' }),
      })
      const d = await res.json().catch(() => ({}))
      if (res.ok && d.offer?.id) router.push(ap(`/admin/offers/${d.offer.id}/view`))
      else showToast(d.error || t('offers.list.addFailed'), 'error')
    } catch {
      showToast(t('offers.list.addFailed'), 'error')
    } finally {
      setCreating(false)
    }
  }

  async function deleteOffer(id: string) {
    const res = await fetch(`/api/admin/product-offers/${id}`, { method: 'DELETE', credentials: 'include' })
    if (res.ok) {
      setOffers(prev => prev.filter(o => o.id !== id))
      showToast(t('offers.list.deleted'), 'success')
    } else showToast(t('offers.list.deleteFailed'), 'error')
  }

  const statusMap = { true: { label: tc('status.active'), tone: 'green' as const }, false: { label: t('offers.paused'), tone: 'muted' as const } }
  const cols: DataCol<OfferListRow>[] = [
    {
      key: 'title',
      label: t('offers.list.cols.offer'),
      sortParam: 'title',
      render: offer => (
        <Link href={ap(`/admin/offers/${offer.id}/view`)} className="flex items-center gap-3 min-w-0 group" onClick={e => e.stopPropagation()}>
          <div className="w-14 h-9 rounded-lg bg-surface-secondary border border-border-default overflow-hidden shrink-0">
            {offer.image_url ? (
              <AdminImage src={offer.image_url} alt="" blurhash={offer.blurhash} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-foreground-muted text-[10px]">{t('offers.list.noImage')}</div>
            )}
          </div>
          <span className="min-w-0 truncate font-semibold text-foreground group-hover:text-accent-500 transition-colors" title={offer.title || undefined}>{offer.title || t('offers.untitled')}</span>
          <DraftLockBadge lock={offer.draft_lock} mine={offer.draft_lock?.mine} />
        </Link>
      ),
    },
    { key: 'slug', label: t('offers.list.cols.link'), hideBelow: 'lg', sortParam: 'slug', render: offer => <span title={offer.slug} className="block max-w-[260px] truncate font-mono text-xs text-foreground-muted">/products?offer={offer.slug}</span> },
    { key: 'products', label: t('offers.list.cols.products'), num: true, sortParam: 'products', render: offer => offer.product_count },
    {
      key: 'status',
      label: t('offers.list.cols.status'),
      sortParam: 'status',
      render: offer => <StatusBadge status={String(offer.is_active)} map={statusMap} />,
    },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div data-tour="offers.intro" className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <p className="text-sm text-foreground">
          {t('offers.list.intro')}
        </p>
        <p className="text-xs text-foreground-muted mt-2">
          {t('offers.list.cardHint')}
        </p>
      </div>

      <ListCards area="offers.list.kpis" opener={cardsOpener} className="" />

      {!loaded ? (
        <OffersListLoading />
      ) : (
      <DataTable<OfferListRow>
        rows={offers}
        cols={cols}
        rowKey={o => o.id}
        loading={loading}
        search={{ placeholder: t('offers.list.search'), match: o => `${o.title} ${o.slug}` }}
        toolbar={
          <>
            <AddListCards opener={cardsOpener} />
            <ExportButton exportKey="offers.list" />
            <RequireWrite scope="coupons:write">
              <button type="button" data-tour="offers.add" onClick={addOffer} disabled={creating} className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50">
                <Plus className="w-4 h-4" />
                {creating ? t('offers.list.adding') : t('offers.list.add')}
              </button>
            </RequireWrite>
          </>
        }
        onRowClick={o => router.push(ap(`/admin/offers/${o.id}/view`))}
        mobileCard={offer => (
          <Link href={ap(`/admin/offers/${offer.id}/view`)} className="flex items-center gap-3 rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5 max-md:min-h-control">
            <div className="w-14 h-9 rounded-lg bg-surface-secondary border border-border-default overflow-hidden shrink-0">
              {offer.image_url ? (
                <AdminImage src={offer.image_url} alt="" blurhash={offer.blurhash} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-foreground-muted text-[10px]">{t('offers.list.noImage')}</div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground truncate" title={offer.title || undefined}>{offer.title || t('offers.untitled')}</p>
              <p className="text-[11px] text-foreground-muted truncate">
                {t('offers.list.productCount', { count: offer.product_count })}
              </p>
            </div>
            <DraftLockBadge lock={offer.draft_lock} mine={offer.draft_lock?.mine} />
            <StatusBadge status={String(offer.is_active)} map={statusMap} />
          </Link>
        )}
        empty={{ title: t('offers.list.emptyTitle'), body: t('offers.list.emptyBody') }}
        rowActions={offer => [
          {
            key: 'delete',
            kind: 'delete',
            label: t('offers.list.deleteOffer'),
            hidden: !canWrite,
            onSelect: () => deleteOffer(offer.id),
            confirm: {
              title: t('offers.list.deleteTitle'),
              message: t('offers.list.deleteMessage'),
              confirmLabel: tc('actions.delete'),
              cancelLabel: tc('actions.cancel'),
              variant: 'danger',
            },
          },
        ]}
      />
      )}
    </div>
  )
}
