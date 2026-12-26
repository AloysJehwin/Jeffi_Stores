'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { api, btnGhost } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import type { EbayCategory } from '@/lib/marketplace/ebay/catalog'
import type { CategoryRow } from '@/lib/marketplace/ebay/categories'
import { EBAY_SITES } from '@/lib/marketplace/ebay/config'

const URL = '/api/admin/marketplaces/ebay/categories'
const siteName = (id: string) => EBAY_SITES.find(s => s.id === id)?.name ?? id
const rowKey = (r: Pick<CategoryRow, 'categoryId' | 'site'>) => `${r.categoryId ?? ''}:${r.site}`

/** eBay's category for each store category with products chosen for eBay, per site: eBay suggests, staff confirm. */
export default function EbayCategories({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const [rows, setRows] = useState<CategoryRow[] | null>(null)
  const [open, setOpen] = useState<{ key: string; list: EbayCategory[] } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    api<{ rows: CategoryRow[] }>(URL).then(r => setRows(r.ok ? r.data.rows : []))
  }, [])

  const suggest = async (r: CategoryRow) => {
    setBusy(rowKey(r))
    const res = await api<{ suggestions: EbayCategory[] }>(`${URL}?${new URLSearchParams({ site: r.site, q: r.categoryName || r.example }).toString()}`)
    setBusy(null)
    if (!res.ok) return toast.error(res.data.error || t('marketplace.common.requestFailed'))
    setOpen({ key: rowKey(r), list: res.data.suggestions })
  }
  const confirm = async (r: CategoryRow, c: EbayCategory) => {
    setBusy(rowKey(r))
    const res = await api<{ choice: CategoryRow['choice'] }>(URL, { method: 'POST', json: { categoryId: r.categoryId, site: r.site, ebayCategoryId: c.id, ebayCategoryName: c.name } })
    setBusy(null)
    if (!res.ok) return toast.error(res.data.error || t('marketplace.common.requestFailed'))
    setRows(list => (list ?? []).map(x => (rowKey(x) === rowKey(r) ? { ...x, choice: res.data.choice } : x)))
    setOpen(null)
  }

  if (!rows) return null
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">{t('marketplace.connect.ebay.categories.title')}</p>
      {!rows.length && <p className="text-xs text-foreground-muted">{t('marketplace.connect.ebay.categories.none')}</p>}
      <ul className="divide-y divide-border-default">
        {rows.map(r => (
          <li key={rowKey(r)} className="space-y-2 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-xs">
                <p className="text-foreground">
                  {r.categoryName ?? t('marketplace.connect.ebay.categories.uncategorised')} · {siteName(r.site)}
                </p>
                <p className="text-foreground-muted">{r.choice ? r.choice.ebayCategoryName ?? r.choice.ebayCategoryId : t('marketplace.connect.ebay.categories.notChosen')}</p>
              </div>
              {canWrite && (
                <button type="button" className={btnGhost} disabled={!!busy} onClick={() => suggest(r)}>
                  <Search className="w-4 h-4" /> {r.choice ? t('marketplace.connect.ebay.categories.change') : t('marketplace.connect.ebay.categories.find')}
                </button>
              )}
            </div>
            {open?.key === rowKey(r) && (
              <div className="flex flex-wrap gap-2">
                {!open.list.length && <p className="text-xs text-foreground-muted">{t('marketplace.connect.ebay.categories.noSuggestions')}</p>}
                {open.list.map(c => (
                  <button key={c.id} type="button" className={btnGhost} disabled={!!busy} onClick={() => confirm(r, c)}>
                    {[...c.path, c.name].join(' › ')}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
