'use client'

import { useEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useWidgetText } from '@/components/admin/widgets/stores'
import type { DashboardAccess, DashboardDoc } from '@/lib/dashboards/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'

// Share a dashboard with the whole team and/or named members, each to view or to edit.

type Share = { adminId: string; name: string; access: 'view' | 'edit' }
type Member = { id: string; name: string }

export function ShareDialog({ doc, onClose, onChange }: { doc: DashboardDoc; onClose: () => void; onChange: (doc: DashboardDoc) => void }) {
  const { t } = useWidgetText()
  const canWrite = useCanWrite('dashboard')
  const url = `/api/admin/analytics/dashboards/${doc.id}`
  const [team, setTeam] = useState<DashboardAccess>(doc.teamAccess)
  const [shares, setShares] = useState<Share[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ shares: Share[]; members: Member[] }>(`${url}/shares`).then(({ ok, data }) => {
      if (!ok) return setError(data.error ?? t('api.loadFailed'))
      setShares(data.shares)
      setMembers(data.members)
    })
  }, [url, t])

  const needle = q.trim().toLowerCase()
  const picks = members.filter((m) => !shares?.some((s) => s.adminId === m.id) && (!needle || m.name.toLowerCase().includes(needle))).slice(0, 8)
  const accessOptions = (['view', 'edit'] as const).map((v) => ({ value: v, label: t(`access.${v}`) }))

  const save = async () => {
    setBusy(true)
    setError(null)
    if (team !== doc.teamAccess) {
      const r = await api<{ dashboard: DashboardDoc }>(url, { method: 'PATCH', json: { teamAccess: team } })
      if (!r.ok) {
        setBusy(false)
        return setError(r.data.error ?? t('api.saveFailed'))
      }
      onChange(r.data.dashboard)
    }
    const r = await api(`${url}/shares`, { method: 'PUT', json: { shares: (shares ?? []).map(({ adminId, access }) => ({ adminId, access })) } })
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? t('api.saveFailed'))
    onClose()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('shareTitle', { name: doc.name })}
      footer={
        <div className="flex w-full justify-end">
          <FormButton type="button" pending={busy} disabled={!shares || !canWrite} onClick={save}>
            {t('save')}
          </FormButton>
        </div>
      }
    >
      <div className="space-y-5 max-md:space-y-4">
        <FormField label={t('teamAccess')} hint={t('teamAccessHint')}>
          <SegmentedControl<DashboardAccess> ariaLabel={t('teamAccess')} value={team} onChange={setTeam} options={(['none', 'view', 'edit'] as const).map((v) => ({ value: v, label: t(`access.${v}`) }))} />
        </FormField>

        <FormField label={t('people')}>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-muted" />
            <input
              type="text"
              role="combobox"
              aria-expanded={open && picks.length > 0}
              aria-label={t('addPerson')}
              placeholder={t('addPerson')}
              value={q}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              onChange={(e) => {
                setQ(e.target.value)
                setOpen(true)
              }}
              className="w-full h-control rounded-lg border border-border-default bg-surface ps-9 pe-3 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:border-accent-500"
            />
            {open && picks.length > 0 && (
              <ul role="listbox" className="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg py-1">
                {picks.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setShares((l) => [...(l ?? []), { adminId: m.id, name: m.name, access: 'view' }])
                        setQ('')
                      }}
                      className="w-full text-start px-3 py-1.5 max-md:min-h-control text-sm text-foreground hover:bg-surface-secondary"
                    >
                      {m.name || t('teamMember')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </FormField>

        {shares === null && !error && <div className="h-16 rounded-lg bg-surface-secondary animate-pulse" />}
        {shares && shares.length > 0 && (
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {shares.map((s) => (
              <li key={s.adminId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{s.name || t('teamMember')}</span>
                <SegmentedControl ariaLabel={t('accessFor', { name: s.name })} value={s.access} onChange={(access) => setShares((l) => (l ?? []).map((x) => (x.adminId === s.adminId ? { ...x, access } : x)))} options={accessOptions} />
                <button type="button" aria-label={t('remove')} title={t('remove')} onClick={() => setShares((l) => (l ?? []).filter((x) => x.adminId !== s.adminId))} className="h-control w-control inline-flex items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary">
                  <X className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  )
}
