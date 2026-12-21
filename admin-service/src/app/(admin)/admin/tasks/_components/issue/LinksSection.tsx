'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, FormButton, useActionToast } from '@/components/admin/kit'
import type { IssueCard, IssueLink } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { IssueKey, PriorityIcon, TypeIcon } from '../ui'
import { groupLinks, parseRelation, RELATIONS, relationId } from './issue-logic'
import { Muted, RemoveButton, Section } from './parts'
import SearchField from './SearchField'
import type { IssueControl } from './use-issue'

// Linked issues grouped by relation ("blocks", "is blocked by"...); add by searching, remove per row.

export default function LinksSection({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const { issue, update, openIssue } = ctl
  const canWrite = useCanWrite('tasks')
  const [adding, setAdding] = useState(false)
  const [rel, setRel] = useState(relationId(RELATIONS[0]))
  const groups = groupLinks(issue.links)

  const add = async (other: IssueCard) => {
    const r = parseRelation(rel)
    if (!r) return
    try {
      const { ok, data } = await api<{ link: IssueLink }>(`/api/admin/tasks/issues/${issue.id}/links`, { method: 'POST', json: { kind: r.kind, toRef: other.key, direction: r.direction } })
      if (!ok || !data.link) return toast.error(data.error || t('issue.links.failed'))
      update(i => ({ ...i, links: [...i.links.filter(l => l.id !== data.link.id), data.link] }))
      setAdding(false)
    } catch {
      toast.error(t('issue.links.failed'))
    }
  }

  const remove = async (link: IssueLink) => {
    update(i => ({ ...i, links: i.links.filter(l => l.id !== link.id) }))
    try {
      const { ok, data } = await api(`/api/admin/tasks/links/${link.id}`, { method: 'DELETE' })
      if (ok) return
      toast.error(data.error || t('issue.links.failed'))
    } catch {
      toast.error(t('issue.links.failed'))
    }
    update(i => ({ ...i, links: [...i.links, link] }))
  }

  if (!issue.links.length && !canWrite) return null
  return (
    <Section title={t('issue.links.title')} count={issue.links.length} addLabel={t('issue.links.add')} onAdd={canWrite && !adding ? () => setAdding(true) : undefined}>
      {adding && (
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start">
          <div className="sm:w-48">
            <AdminSelect sm ariaLabel={t('issue.links.relation')} value={rel} onChange={setRel} options={RELATIONS.map(r => ({ value: relationId(r), label: t(`issue.links.rel.${relationId(r)}`) }))} />
          </div>
          <div className="min-w-0 flex-1">
            <SearchField<IssueCard>
              autoFocus
              label={t('issue.links.search')}
              load={async q => {
                const { ok, data } = await api<{ issues: IssueCard[] }>(`/api/admin/tasks/search?q=${encodeURIComponent(q)}`)
                return ok ? (data.issues ?? []).filter(i => i.id !== issue.id) : []
              }}
              keyOf={i => i.id}
              render={i => (
                <>
                  <TypeIcon type={i.type} className="h-4 w-4 shrink-0" />
                  <span className="shrink-0 font-mono text-xs text-foreground-muted">{i.key}</span>
                  <span className="truncate">{i.title}</span>
                </>
              )}
              onPick={i => void add(i)}
              onEscape={() => setAdding(false)}
              emptyText={t('board.search.none')}
            />
          </div>
          <FormButton type="button" variant="secondary" onClick={() => setAdding(false)}>
            {tc('actions.cancel')}
          </FormButton>
        </div>
      )}
      {groups.length ? (
        <div className="space-y-3">
          {groups.map(g => (
            <div key={relationId(g.relation)}>
              <p className="mb-1 text-xs font-medium text-foreground-muted">{t(`issue.links.rel.${relationId(g.relation)}`)}</p>
              <ul className="divide-y divide-border-default rounded-lg border border-border-default">
                {g.links.map(l => (
                  <li key={l.id} className="flex min-w-0 items-center gap-2 px-3 py-1.5">
                    <TypeIcon type={l.issue.type} className="h-4 w-4 shrink-0" />
                    <IssueKey issueKey={l.issue.key} done={l.issue.statusCategory === 'done'} onOpen={openIssue ? () => openIssue(l.issue.key) : undefined} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-sm">{l.issue.title}</span>
                    <PriorityIcon priority={l.issue.priority} className="h-4 w-4 shrink-0" />
                    {canWrite && <RemoveButton label={t('issue.links.remove', { key: l.issue.key })} onClick={() => void remove(l)} />}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        !adding && <Muted>{t('issue.links.none')}</Muted>
      )}
    </Section>
  )
}
