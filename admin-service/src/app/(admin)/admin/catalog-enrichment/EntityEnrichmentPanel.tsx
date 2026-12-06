'use client'

// Review AI proposals for brand / category fields. Written copy is ticked by default; facts start
// unticked until the admin checks them (lib/catalog/entity-enrichment.ts).
import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { CheckCircle, Loader2, Play, XCircle } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { EmptyState, badgeCls, fetchJson } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'

interface ProposedField {
  key: string
  label: string
  role: 'draft' | 'suggest'
  value: unknown
  current: unknown
  source: string | null
}

interface Proposal {
  id: string
  entityType: 'brand' | 'category'
  entityId: string
  entityName: string | null
  status: string
  error: string | null
  proposedAt: string
  faqs: Array<{ question: string; answer: string }>
  fields: ProposedField[]
}

const show = (v: unknown) =>
  v == null || v === ''
    ? '—'
    : Array.isArray(v)
      ? v.join(', ')
      : typeof v === 'object'
        ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${x}`).join(' · ')
        : String(v)

export default function EntityEnrichmentPanel() {
  const { showToast } = useToast()
  const t = useTranslations('admin.commerce')
  const [type, setType] = useState<'all' | 'brand' | 'category'>('all')
  const [status, setStatus] = useState('proposed')
  const [items, setItems] = useState<Proposal[] | null>(null)
  const [picked, setPicked] = useState<Record<string, Set<string>>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ status, ...(type !== 'all' ? { type } : {}) })
    try {
      const data = await fetchJson<{ proposals: Proposal[] }>(`/api/admin/catalog-enrichment/entities?${qs}`)
      setItems(data.proposals)
      setPicked(Object.fromEntries(data.proposals.map(p => [p.id, new Set(p.fields.filter(f => f.role === 'draft').map(f => f.key))])))
    } catch (err: any) {
      showToast(err?.message || t('enrichment.toasts.loadFailed'), 'error')
      setItems([])
    }
  }, [type, status, showToast, t])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (kind: 'brand' | 'category') => {
    setBusy(`run-${kind}`)
    try {
      const data = await fetchJson<{ message: string }>('/api/admin/catalog-enrichment/entities', undefined, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: kind }),
      })
      showToast(data.message, 'success')
    } catch (err: any) {
      showToast(err?.message || t('enrichment.toasts.runFailed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const decide = async (p: Proposal, action: 'approve' | 'reject') => {
    setBusy(p.id)
    try {
      const data = await fetchJson<{ applied?: string[]; faqsAdded?: number }>(`/api/admin/catalog-enrichment/entities/${p.id}`, undefined, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, fields: [...(picked[p.id] ?? [])] }),
      })
      const name = String(p.entityName)
      const fields = data.applied?.length ?? 0
      showToast(
        action === 'approve'
          ? data.faqsAdded
            ? t('enrichment.toasts.savedFieldsFaqs', { fields, faqs: data.faqsAdded, name })
            : t('enrichment.toasts.savedFields', { fields, name })
          : t('enrichment.toasts.rejectedFor', { name }),
        'success'
      )
      setItems(prev => (prev ?? []).filter(x => x.id !== p.id))
    } catch (err: any) {
      showToast(err?.message || t('enrichment.toasts.failed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const toggle = (id: string, key: string) =>
    setPicked(prev => {
      const next = new Set(prev[id] ?? [])
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return { ...prev, [id]: next }
    })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <AdminSelect
            sm
            value={type}
            onChange={v => setType(v as typeof type)}
            options={[
              { value: 'all', label: t('enrichment.entity.all') },
              { value: 'brand', label: t('enrichment.entity.brands') },
              { value: 'category', label: t('enrichment.entity.categories') },
            ]}
          />
          <AdminSelect
            sm
            value={status}
            onChange={setStatus}
            options={[
              { value: 'proposed', label: t('enrichment.entity.toReview') },
              { value: 'approved', label: t('enrichment.status.approved') },
              { value: 'rejected', label: t('enrichment.status.rejected') },
              { value: 'failed', label: t('enrichment.status.failed') },
            ]}
          />
        </div>
        <RequireWrite scope="catalog_enrichment:write">
          <div className="flex gap-2">
            {(['brand', 'category'] as const).map(kind => (
              <button
                key={kind}
                onClick={() => run(kind)}
                disabled={!!busy}
                className="control-md bg-surface-elevated hover:bg-surface-secondary text-foreground border border-border-default font-semibold disabled:opacity-50"
              >
                {busy === `run-${kind}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                {kind === 'brand' ? t('enrichment.entity.enrichBrands') : t('enrichment.entity.enrichCategories')}
              </button>
            ))}
          </div>
        </RequireWrite>
      </div>

      {items == null ? (
        <div className="flex justify-center py-10 text-foreground-muted">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title={status === 'proposed' ? t('enrichment.entity.nothingToReview') : t('enrichment.entity.noProposals')}
          body={t('enrichment.entity.emptyBody')}
        />
      ) : (
        items.map(p => (
          <div key={p.id} className="rounded-xl border border-border-default bg-surface-elevated">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className={badgeCls(p.entityType === 'brand' ? 'blue' : 'green')}>{p.entityType === 'brand' ? t('enrichment.entity.brandBadge') : t('enrichment.entity.categoryBadge')}</span>
                <a
                  href={ap(`/admin/${p.entityType === 'brand' ? 'brands' : 'categories'}/${p.entityId}/edit`)}
                  className="truncate text-sm font-semibold text-foreground hover:text-accent-500"
                  title={p.entityName ?? p.entityId}
                >
                  {p.entityName ?? p.entityId}
                </a>
                {p.error && <span className={`${badgeCls('red')} min-w-0 truncate`} title={p.error}>{p.error}</span>}
              </div>
              {p.status === 'proposed' && (
                <RequireWrite scope="catalog_enrichment:write">
                  <div className="flex gap-2">
                    <button
                      onClick={() => decide(p, 'approve')}
                      disabled={busy === p.id || !(picked[p.id]?.size || p.faqs.length)}
                      className="control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50"
                    >
                      {busy === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                      {t('enrichment.entity.saveSelected')}
                    </button>
                    <button
                      onClick={() => decide(p, 'reject')}
                      disabled={busy === p.id}
                      className="control-md bg-surface-elevated hover:bg-surface-secondary text-foreground border border-border-default font-semibold disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      {t('enrichment.actions.reject')}
                    </button>
                  </div>
                </RequireWrite>
              )}
            </div>
            <div className="divide-y divide-border-default">
              {p.fields.map(f => (
                <label key={f.key} className="flex gap-3 px-4 py-2.5 text-sm">
                  {p.status === 'proposed' && (
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={picked[p.id]?.has(f.key) ?? false}
                      onChange={() => toggle(p.id, f.key)}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{f.label}</span>
                      {f.role === 'suggest' && <span className={badgeCls('amber')}>{t('enrichment.entity.checkThis')}</span>}
                    </div>
                    <p className="mt-0.5 whitespace-pre-line text-foreground-secondary">{show(f.value)}</p>
                    {f.source && <p className="mt-0.5 text-xs text-foreground-muted">{t('enrichment.entity.why', { source: f.source })}</p>}
                    {f.current != null && f.current !== '' && (
                      <p className="mt-0.5 text-xs text-foreground-muted">{t('enrichment.entity.now', { value: show(f.current) })}</p>
                    )}
                  </div>
                </label>
              ))}
              {p.faqs.length > 0 && (
                <div className="px-4 py-2.5 text-sm">
                  <p className="font-medium text-foreground">{t('enrichment.entity.faqs', { count: p.faqs.length })}</p>
                  <ul className="mt-1 space-y-1 text-foreground-secondary">
                    {p.faqs.map((q, i) => (
                      <li key={i}>
                        <span className="font-medium">{q.question}</span> {q.answer}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  )
}
