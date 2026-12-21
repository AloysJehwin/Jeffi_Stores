'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, FormButton, useActionToast } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import { TASK_RECORD_KINDS, type TaskRecordRef } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Muted, RemoveButton, Section } from './parts'
import SearchField from './SearchField'
import type { IssueControl } from './use-issue'

// Store records the issue is about (orders, invoices, products...): open, add by searching, remove.

interface Hit {
  kind: string
  id: string
  title: string
  subtitle: string | null
}

const LINKABLE = new Set<string>([...TASK_RECORD_KINDS, 'customer'])

export default function RecordsSection({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const { issue, update, reload } = ctl
  const canWrite = useCanWrite('tasks')
  const [adding, setAdding] = useState(false)
  const [kind, setKind] = useState('')
  const kindName = (k: string) => (LINKABLE.has(k) ? t(`create.kind.${k}`) : k)

  const add = async (hit: Hit) => {
    try {
      const { ok, data } = await api(`/api/admin/tasks/issues/${issue.id}/records`, { method: 'POST', json: { kind: hit.kind, id: hit.id } })
      if (!ok) return toast.error(data.error || t('issue.records.failed'))
      setAdding(false)
      await reload()
    } catch {
      toast.error(t('issue.records.failed'))
    }
  }

  const remove = async (r: TaskRecordRef) => {
    const same = (x: TaskRecordRef) => x.kind === r.kind && x.id === r.id
    update(i => ({ ...i, records: i.records.filter(x => !same(x)) }))
    try {
      const { ok, data } = await api(`/api/admin/tasks/issues/${issue.id}/records?kind=${encodeURIComponent(r.kind)}&id=${encodeURIComponent(r.id)}`, { method: 'DELETE' })
      if (ok) return
      toast.error(data.error || t('issue.records.failed'))
    } catch {
      toast.error(t('issue.records.failed'))
    }
    update(i => ({ ...i, records: [...i.records, r] }))
  }

  if (!issue.records.length && !canWrite) return null
  return (
    <Section title={t('issue.records.title')} count={issue.records.length} addLabel={t('issue.records.add')} onAdd={canWrite && !adding ? () => setAdding(true) : undefined}>
      {adding && (
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start">
          <div className="sm:w-44">
            <AdminSelect sm ariaLabel={t('issue.records.kind')} value={kind} onChange={setKind} options={[{ value: '', label: t('issue.records.anyKind') }, ...['customer', ...TASK_RECORD_KINDS].map(k => ({ value: k, label: kindName(k) }))]} />
          </div>
          <div className="min-w-0 flex-1">
            <SearchField<Hit>
              autoFocus
              label={t('issue.records.search')}
              load={async q => {
                const { ok, data } = await api<{ hits: Hit[] }>(`/api/admin/tasks/records/search?q=${encodeURIComponent(q)}${kind ? `&kind=${kind}` : ''}`)
                return ok ? (data.hits ?? []).filter(h => LINKABLE.has(h.kind) && !issue.records.some(r => r.kind === h.kind && r.id === h.id)) : []
              }}
              keyOf={h => `${h.kind}:${h.id}`}
              render={h => (
                <>
                  <span className="shrink-0 rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase text-foreground-muted">{kindName(h.kind)}</span>
                  <span className="min-w-0 flex-1 truncate">{h.title}</span>
                  {h.subtitle && <span className="hidden max-w-[40%] truncate text-xs text-foreground-muted sm:inline">{h.subtitle}</span>}
                </>
              )}
              onPick={h => void add(h)}
              onEscape={() => setAdding(false)}
              emptyText={t('issue.records.noMatch')}
            />
          </div>
          <FormButton type="button" variant="secondary" onClick={() => setAdding(false)}>
            {tc('actions.cancel')}
          </FormButton>
        </div>
      )}
      {issue.records.length ? (
        <ul className="divide-y divide-border-default rounded-lg border border-border-default">
          {issue.records.map(r => (
            <li key={`${r.kind}:${r.id}`} className="flex min-w-0 items-center gap-2 px-3 py-1.5">
              <span className="shrink-0 rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase text-foreground-muted">{kindName(r.kind)}</span>
              {r.href ? (
                <Link href={ap(r.href)} className="min-w-0 flex-1 truncate text-sm text-accent-600 hover:underline">
                  {r.label ?? r.id}
                </Link>
              ) : (
                <span className="min-w-0 flex-1 truncate text-sm text-foreground-muted">{r.label ?? t('issue.records.gone')}</span>
              )}
              {canWrite && <RemoveButton label={t('issue.records.remove', { name: r.label ?? kindName(r.kind) })} onClick={() => void remove(r)} />}
            </li>
          ))}
        </ul>
      ) : (
        !adding && <Muted>{t('issue.records.none')}</Muted>
      )}
    </Section>
  )
}
