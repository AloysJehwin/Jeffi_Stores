'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { LoadingTable } from '@/components/admin/kit/skeleton'

interface CategoryRow {
  categoryId: string
  name: string
  parentId: string | null
  parentName: string | null
  products: number
  days: number | null
}

const inputClass =
  'field-sm w-32 border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent disabled:opacity-60'

// Which categories are consumables, and how often they're typically reordered. The Replenishment
// campaign only reminds customers about products in a category with a value here (or its parent's).
export default function ReorderIntervalsPanel() {
  const t = useTranslations('admin.customers')
  const { showToast } = useToast()
  const canWrite = useCanWrite('campaigns')
  const [rows, setRows] = useState<CategoryRow[] | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const paged = usePagedRows(rows ?? [])

  const load = (categories: CategoryRow[]) => {
    setRows(categories)
    setValues(Object.fromEntries(categories.map(c => [c.categoryId, c.days == null ? '' : String(c.days)])))
  }

  useEffect(() => {
    fetch('/api/admin/campaigns/reorder-intervals', { credentials: 'include' })
      .then(async res => {
        const body = await res.json().catch(() => null)
        if (!res.ok) throw new Error(body?.error || t('campaigns.reorder.loadFailed'))
        load(body.categories)
      })
      .catch(err => setError(err.message))
    // Mount only: a new translator must not reload over unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const parentDays = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of rows ?? []) map.set(row.categoryId, values[row.categoryId] ?? '')
    return map
  }, [rows, values])

  const changed = (rows ?? []).filter(
    row => (values[row.categoryId] ?? '') !== (row.days == null ? '' : String(row.days))
  )
  const invalid = changed.some(row => {
    const text = values[row.categoryId] ?? ''
    if (text === '') return false
    const n = Number(text)
    return !Number.isInteger(n) || n < 1 || n > 365
  })
  const consumables = (rows ?? []).filter(row => (values[row.categoryId] ?? '') !== '').length

  const save = async () => {
    if (saving || invalid || changed.length === 0) return
    setSaving(true)
    try {
      const res = await fetch('/api/admin/campaigns/reorder-intervals', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          intervals: changed.map(row => {
            const text = values[row.categoryId] ?? ''
            return { categoryId: row.categoryId, days: text === '' ? null : Number(text) }
          }),
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        showToast(body?.error || t('campaigns.reorder.saveFailed'), 'error')
        return
      }
      load(body.categories)
      showToast(t('campaigns.reorder.saved'), 'success')
    } catch {
      showToast(t('campaigns.reorder.saveFailed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default">
      <div className="p-4 sm:p-5 border-b border-border-default space-y-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('campaigns.reorder.title')}</h2>
        <p className="text-sm text-foreground-secondary">
          {t('campaigns.reorder.help')}
        </p>
        {rows && (
          <p className="text-xs text-foreground-muted">
            {consumables === 0
              ? t('campaigns.reorder.noneSet')
              : t('campaigns.reorder.set', { count: consumables, n: String(consumables) })}
          </p>
        )}
      </div>

      {error ? (
        <p className="[overflow-wrap:anywhere] p-6 text-sm text-red-600">{error}</p>
      ) : !rows ? (
        <LoadingTable bare rows={5} columns={[t('campaigns.reorder.category'), t('campaigns.reorder.products'), t('campaigns.reorder.every')]} numeric={[t('campaigns.reorder.products')]} />
      ) : rows.length === 0 ? (
        <p className="p-6 text-sm text-foreground-muted">{t('campaigns.reorder.empty')}</p>
      ) : (
        <>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-elevated">
              <tr className="text-left text-xs uppercase tracking-wide text-foreground-muted">
                <th className="px-4 py-2 font-medium">{t('campaigns.reorder.category')}</th>
                <th className="px-4 py-2 font-medium text-right">{t('campaigns.reorder.products')}</th>
                <th className="px-4 py-2 font-medium">{t('campaigns.reorder.every')}</th>
              </tr>
            </thead>
            <tbody>
              {paged.shown.map(row => {
                const inherited = row.parentId ? parentDays.get(row.parentId) : ''
                return (
                  <tr key={row.categoryId} className="border-t border-border-default">
                    <td
                      className={`px-4 py-2 ${row.parentId ? 'pl-8 text-foreground-secondary' : 'font-medium text-foreground'}`}
                    >
                      {row.name}
                    </td>
                    <td className="px-4 py-2 text-right text-foreground-secondary tabular-nums">{row.products}</td>
                    <td className="px-4 py-2">
                      <input
                        inputMode="numeric"
                        aria-label={t('campaigns.reorder.inputLabel', { name: row.name })}
                        value={values[row.categoryId] ?? ''}
                        onChange={e =>
                          setValues(v => ({ ...v, [row.categoryId]: e.target.value.replace(/\D/g, '').slice(0, 3) }))
                        }
                        placeholder={inherited ? t('campaigns.reorder.fromParent', { days: inherited }) : '—'}
                        disabled={!canWrite}
                        className={inputClass}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pager className="px-4 pb-3" control={paged.pager} noun={t('campaigns.nouns.categories')} />
        </>
      )}

      {rows && rows.length > 0 && (
        <div className="p-4 flex flex-wrap items-center gap-3 border-t border-border-default">
          {canWrite ? (
            <button
              type="button"
              onClick={save}
              disabled={saving || invalid || changed.length === 0}
              className="control-sm bg-accent-500 hover:bg-accent-600 text-white font-semibold transition-colors disabled:opacity-60"
            >
              {saving ? t('campaigns.reorder.saving') : t('campaigns.reorder.save')}
            </button>
          ) : (
            <p className="text-xs text-foreground-muted">{t('campaigns.reorder.readOnly')}</p>
          )}
          {invalid && <p className="text-xs text-red-500">{t('campaigns.reorder.invalid')}</p>}
        </div>
      )}
    </div>
  )
}
