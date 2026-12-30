'use client'

import Link from 'next/link'
import { useLocale, useTimeZone, useTranslations } from 'next-intl'
import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Clock, File, Film, Headphones, Infinity as InfinityIcon, Repeat, SearchX, Store } from 'lucide-react'
import { useVaultSearch } from './VaultShell'
import { accessText } from './access-text'
import {
  facetCounts,
  filterLibrary,
  primaryKind,
  type LibraryItem,
  type LibraryKind,
} from '@/lib/vault/library-filter'

const KIND_ICON: Record<LibraryKind, typeof Film> = { video: Film, audio: Headphones, pdf: BookOpen, other: File }

export default function LibraryGrid({
  items,
  storeUrl,
  initialQuery = '',
}: {
  items: LibraryItem[]
  storeUrl: string
  initialQuery?: string
}) {
  const t = useTranslations('account')
  const { query, setQuery } = useVaultSearch()
  const [category, setCategory] = useState<string | null>(null)
  const [brand, setBrand] = useState<string | null>(null)

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery)
  }, [initialQuery, setQuery])

  const categories = useMemo(() => facetCounts(items, it => it.category), [items])
  // Brand chips reflect the chosen category so a pick never leads to an empty grid.
  const brands = useMemo(
    () => facetCounts(category ? items.filter(it => it.category === category) : items, it => it.brand),
    [items, category]
  )
  const visible = useMemo(
    () => filterLibrary(items, { query, category, brand }),
    [items, query, category, brand]
  )
  const filtering = !!category || !!brand || query.trim() !== ''

  return (
    <main className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 sm:pt-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{t('vault.grid.title')}</h1>
          <p className="mt-1 text-sm text-neutral-400">
            {items.length === 0
              ? t('vault.grid.emptyHint')
              : filtering
                ? t('vault.grid.countShown', { count: items.length, shown: visible.length })
                : t('vault.grid.count', { count: items.length })}
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState storeUrl={storeUrl} />
      ) : (
        <>
          {categories.length > 0 && (
            <ChipRow
              label={t('vault.grid.filterCategory')}
              allLabel={t('vault.grid.all')}
              allCount={items.length}
              options={categories}
              value={category}
              onChange={v => {
                setCategory(v)
                setBrand(null)
              }}
            />
          )}
          {brands.length > 1 && (
            <ChipRow label={t('vault.grid.filterBrand')} allLabel={t('vault.grid.allBrands')} options={brands} value={brand} onChange={setBrand} subtle />
          )}
          <div className="mb-4" />

          {visible.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-white/10 px-6 py-16 text-center">
              <SearchX className="h-8 w-8 text-neutral-500" aria-hidden />
              <p className="mt-3 font-medium text-neutral-200">{t('vault.grid.noMatches')}</p>
              <p className="mt-1 text-sm text-neutral-500">{t('vault.grid.noMatchesHint')}</p>
              <button
                type="button"
                onClick={() => {
                  setCategory(null)
                  setBrand(null)
                  setQuery('')
                }}
                className="mt-5 min-h-11 max-md:min-h-control rounded-lg bg-white/[0.08] px-4 py-2 text-sm text-neutral-100 hover:bg-white/[0.12] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                {t('vault.grid.clearFilters')}
              </button>
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
              {visible.map(it => (
                <LibraryCard key={it.product_id} item={it} />
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  )
}

function LibraryCard({ item }: { item: LibraryItem }) {
  const t = useTranslations('account')
  const locale = useLocale()
  // The vault has no store config; next-intl carries the store's zone (IntlProvider).
  const timeZone = useTimeZone()
  const kind = primaryKind(item.kinds)
  const Icon = KIND_ICON[kind]
  const wide = kind === 'video'
  const lifetime = !item.access_expires_at

  return (
    <li className={wide ? 'col-span-2' : undefined}>
      <Link
        href={`/item/${encodeURIComponent(item.product_id)}`}
        className="group block overflow-hidden rounded-xl bg-neutral-900 ring-1 ring-white/[0.06] transition duration-200 hover:-translate-y-0.5 hover:ring-white/20 hover:shadow-xl hover:shadow-black/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        <div className={`relative overflow-hidden bg-neutral-800 ${wide ? 'aspect-video' : 'aspect-[3/4]'}`}>
          {item.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.cover_url}
              alt=""
              loading="lazy"
              draggable={false}
              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-800 to-neutral-900">
              <Icon className="h-10 w-10 text-neutral-600" aria-hidden />
            </div>
          )}
          <div className="absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-1.5 p-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
              <Icon className="h-3 w-3" aria-hidden />
              {t(`vault.kind.${kind}`)}
            </span>
            {item.source === 'subscription' ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/85 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
                <Repeat className="h-3 w-3" aria-hidden />
                {t('vault.subscription')}
              </span>
            ) : null}
          </div>
        </div>
        <div className="p-3">
          {item.category || item.brand ? (
            <p className="mb-0.5 truncate text-[11px] uppercase tracking-wide text-neutral-500">
              {[item.category, item.brand].filter(Boolean).join(' · ')}
            </p>
          ) : null}
          <p className="line-clamp-2 text-sm font-medium leading-snug text-neutral-100 group-hover:text-white">{item.title}</p>
          <p className={`mt-1.5 flex items-center gap-1 text-xs ${lifetime ? 'text-neutral-500' : 'text-amber-300/90'}`}>
            {lifetime ? <InfinityIcon className="h-3.5 w-3.5" aria-hidden /> : <Clock className="h-3.5 w-3.5" aria-hidden />}
            {accessText(t, locale, item.access_expires_at, timeZone)}
            {item.file_count > 1 ? <span className="text-neutral-500"> · {t('vault.fileCount', { count: item.file_count })}</span> : null}
          </p>
        </div>
      </Link>
    </li>
  )
}

function ChipRow({
  label,
  allLabel,
  allCount,
  options,
  value,
  onChange,
  subtle = false,
}: {
  label: string
  allLabel: string
  allCount?: number
  options: { value: string; count: number }[]
  value: string | null
  onChange: (v: string | null) => void
  subtle?: boolean
}) {
  const chip = (key: string, text: string, count: number | undefined, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex min-h-control shrink-0 items-center gap-1.5 rounded-full px-3.5 md:min-h-0 ${subtle ? 'py-1 text-xs' : 'py-1.5 text-sm'} transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
        active
          ? 'bg-white text-neutral-950'
          : 'bg-white/[0.05] text-neutral-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.09]'
      }`}
    >
      {text}
      {count !== undefined ? <span className="text-xs tabular-nums text-neutral-500">{count}</span> : null}
    </button>
  )
  return (
    <div role="tablist" aria-label={label} className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      {chip('__all', allLabel, allCount, value === null, () => onChange(null))}
      {options.map(o => chip(o.value, o.value, o.count, value === o.value, () => onChange(o.value)))}
    </div>
  )
}

function EmptyState({ storeUrl }: { storeUrl: string }) {
  const t = useTranslations('account')
  return (
    <div className="flex flex-col items-center rounded-2xl border border-white/[0.06] bg-gradient-to-b from-white/[0.03] to-transparent px-6 py-20 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/10 ring-1 ring-indigo-400/20">
        <BookOpen className="h-7 w-7 text-indigo-300" aria-hidden />
      </div>
      <h2 className="mt-5 text-lg font-semibold text-white">{t('vault.grid.noPurchases')}</h2>
      <p className="mt-1 max-w-sm text-sm text-neutral-400">
        {t('vault.grid.noPurchasesHint')}
      </p>
      <a
        href={storeUrl}
        className="mt-6 inline-flex min-h-11 max-md:min-h-control items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-neutral-950 hover:bg-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        <Store className="h-4 w-4" aria-hidden />
        {t('vault.grid.browse')}
      </a>
    </div>
  )
}
