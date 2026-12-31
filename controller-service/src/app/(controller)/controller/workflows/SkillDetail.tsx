'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { CheckCircle2, Eye, EyeOff } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { ActionCorner, api, Badge, btnGhost, btnPrimary, Tabs } from '@/components/admin/kit/core'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { SkillMeta } from '@controller/lib/outreach/agent/types'
import { AGENT_STATUS_TONE, API, versionRef, type SkillSummary, type SkillValidation, type SkillVersionRow } from './shared'
import { useOutreachText } from './outreach-text'
import SkillEditor from './SkillEditor'
import SkillPreview from './SkillPreview'
import AgentPanels from './AgentPanels'
import AgentJobsClient from './AgentJobsClient'
import Ltr from '@/components/ui/Ltr'

type Detail = { skill: SkillSummary; versions: SkillVersionRow[]; lists: { id: string; name: string; pinned_version_id: string | null }[]; builtinNewer?: { builtin: string | null; current: string | null; content: string } | null }

const counts = (v: SkillVersionRow['validation']) => {
  const issues = ((v as SkillValidation).issues ?? []) as SkillValidation['issues']
  const errors = issues.filter(i => i.level === 'error').length
  return { errors, warnings: issues.length - errors, ok: (v as SkillValidation).ok }
}

export default function SkillDetail({ id, existingSlugs, onBack, onChanged }: { id: string; existingSlugs: string[]; onBack: () => void; onChanged: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const text = useOutreachText()
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [viewId, setViewId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [tab, setTab] = useState<'overview' | 'jobs'>('overview')

  const load = useCallback(async () => {
    const { ok, data } = await api<Detail>(`${API}/skills/${id}`)
    if (!ok) return setError(data.error || t('outreach.detail.loadFailed'))
    setError(null)
    setD(data)
  }, [id, t])
  useEffect(() => {
    load()
  }, [load])

  async function makeCurrent(v: SkillVersionRow) {
    setBusy(v.id)
    const { ok, data } = await api(`${API}/skills/${id}`, { method: 'PATCH', json: { current_version_id: v.id } })
    setBusy(null)
    if (!ok) return toast.error(data.error || t('outreach.detail.currentFailed'))
    toast.success(t('outreach.detail.nowCurrent', { version: versionRef(v) }))
    await load()
    onChanged()
  }

  async function addVersion(content: string) {
    const { ok, data } = await api<{ validation?: SkillValidation; version?: SkillVersionRow }>(`${API}/skills/${id}/versions`, { method: 'POST', json: { content } })
    if (!ok) return { ok: false, error: data.error, validation: data.validation }
    toast.success(t('outreach.detail.uploaded', { version: String(data.version?.version ?? '') }).trim())
    setAdding(false)
    setDraft('')
    await load()
    onChanged()
    return { ok: true }
  }

  async function setStatus(status: 'active' | 'paused') {
    setBusy('status')
    const { ok, data } = await api(`${API}/skills/${id}`, { method: 'PATCH', json: { status } })
    setBusy(null)
    if (!ok) return toast.error(data.error || (status === 'active' ? t('outreach.detail.activateFailed') : t('outreach.detail.pauseFailed')))
    toast.success(status === 'active' ? t('outreach.detail.activated') : t('outreach.detail.paused'))
    await load()
    onChanged()
  }

  async function archive() {
    setBusy('archive')
    const { ok, data } = await api(`${API}/skills/${id}`, { method: 'DELETE' })
    setBusy(null)
    setConfirming(false)
    if (!ok) return toast.error(data.error || t('outreach.detail.archiveFailed'))
    toast.success(t('outreach.detail.archived'))
    onChanged()
    onBack()
  }

  if (error) return <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!d) return <div className="h-48 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />
  const { skill, versions, lists } = d
  const viewing = versions.find(v => v.id === viewId) ?? null
  const previewing = viewing ?? versions.find(v => v.id === skill.current_version_id) ?? versions[0] ?? null
  const languages = ((previewing?.meta as Partial<SkillMeta> | undefined)?.languages ?? []) as string[]
  const archived = !!skill.archived_at
  const current = versions.find(v => v.id === skill.current_version_id) ?? versions[0] ?? null
  const curMeta = (current?.meta ?? {}) as Partial<SkillMeta>
  const hasMeta = !!curMeta.name
  const marks = (
    <>
      <Badge tone="blue">{text.audience(skill.audience)}</Badge>
      {skill.purpose === 'promotional' && <Badge tone="amber">{text.purpose('promotional')}</Badge>}
      {skill.is_default && <Badge tone="green">{t('outreach.skills.default')}</Badge>}
    </>
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card
        title={skill.title}
        hint={<span className="font-mono"><Ltr>{skill.slug}</Ltr></span>}
        action={
          // On a phone one status (Archived once archived), Activate and "…"; the other marks wait in the card.
          <div className="flex flex-wrap items-center gap-2 max-md:flex-nowrap max-md:gap-1.5">
            <span className={archived ? 'max-md:hidden' : undefined}><Badge tone={AGENT_STATUS_TONE[skill.status]}>{text.agentStatus(skill.status)}</Badge></span>
            <span className="contents max-md:hidden">{marks}</span>
            {archived && <Badge tone="amber">{t('outreach.skills.archived')}</Badge>}
            <ActionCorner
              className="flex items-center gap-2 max-md:gap-1.5"
              primary={
                canWrite &&
                !archived &&
                skill.status !== 'active' && (
                  <button type="button" className={btnPrimary} disabled={busy === 'status'} onClick={() => setStatus('active')}>
                    {t('outreach.detail.activate')}
                  </button>
                )
              }
            >
              <button type="button" className={btnGhost} onClick={onBack}>
                {t('outreach.detail.back')}
              </button>
              {canWrite && !archived && skill.status === 'active' && (
                <button type="button" className={btnGhost} disabled={busy === 'status'} onClick={() => setStatus('paused')}>
                  {t('outreach.detail.pause')}
                </button>
              )}
              {canWrite && !archived && current && (
                <button type="button" className={btnGhost} onClick={() => { setDraft(current.content); setAdding(true); setTab('overview') }}>
                  {tc('actions.edit')}
                </button>
              )}
              {canWrite && !archived && (
                <button type="button" className={btnGhost} onClick={() => { setDraft(''); setAdding(a => !a); setTab('overview') }}>
                  {t('outreach.detail.uploadVersion')}
                </button>
              )}
              {canWrite && !archived && (
                <button type="button" className={btnGhost} disabled={busy === 'archive'} onClick={() => setConfirming(true)}>
                  {t('outreach.detail.archive')}
                </button>
              )}
            </ActionCorner>
          </div>
        }
      >
        <div className="mb-2 flex flex-wrap items-center gap-1.5 empty:hidden md:hidden">{marks}</div>
        {skill.description && <p className="text-sm text-foreground-muted">{skill.description}</p>}
        {skill.status === 'draft' && !archived && <p className="mt-1 text-xs text-foreground-muted">{t('outreach.detail.draftNote')}</p>}
        {d.builtinNewer && !archived && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm text-foreground">
            <p className="min-w-0 flex-1 basis-60 break-words">{t('outreach.detail.builtinNewer', { builtin: d.builtinNewer.builtin ?? '', current: d.builtinNewer.current ?? '' })}</p>
            {canWrite && (
              <button type="button" className={btnGhost} onClick={() => { setDraft(d.builtinNewer!.content); setAdding(true); setTab('overview') }}>
                {t('outreach.detail.takeBuiltin')}
              </button>
            )}
          </div>
        )}
      </Card>
      <ConfirmDialog
        open={confirming}
        title={t('outreach.detail.archive')}
        message={t('outreach.detail.archiveNote')}
        confirmLabel={t('outreach.detail.confirmArchive')}
        cancelLabel={t('outreach.actions.keep')}
        onClose={yes => {
          setConfirming(false)
          if (yes) archive()
        }}
      />

      <Tabs
        tabs={[{ id: 'overview', label: t('outreach.detail.overview') }, { id: 'jobs', label: t('outreach.detail.jobs') }]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'jobs' && (
        <AgentJobsClient agentId={id} agentStatus={skill.status} inputs={skill.inputs ?? {}} outcomes={skill.outcomes ?? []} canWrite={canWrite && !archived} />
      )}

      {tab === 'overview' && (<>
      {adding && (
        <SkillEditor
          title={t('outreach.detail.newVersion')}
          hint={t('outreach.detail.newVersionHint')}
          content={draft}
          setContent={setDraft}
          onSave={addVersion}
          saveLabel={t('outreach.detail.saveVersion')}
          canWrite={canWrite}
          existingSlugs={existingSlugs.filter(s => s !== skill.slug)}
          onCancel={() => setAdding(false)}
        />
      )}

      <Card title={t('outreach.detail.versions')} flush>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                <th className="px-4 sm:px-5 py-1.5">{t('outreach.detail.version')}</th>
                <th className="py-1.5 pe-3">{t('outreach.detail.source')}</th>
                <th className="py-1.5 pe-3">{t('outreach.detail.created')}</th>
                <th className="py-1.5 pe-3">{t('outreach.detail.check')}</th>
                <th className="py-1.5 pe-3">{t('outreach.detail.sha256')}</th>
                <th className="py-1.5 pe-4 sm:pe-5 text-end">{t('outreach.detail.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {versions.map(v => {
                const c = counts(v.validation)
                const current = v.id === skill.current_version_id
                return (
                  <tr key={v.id} className="border-t border-border-default/60">
                    <td className="px-4 sm:px-5 py-2 whitespace-nowrap">
                      <span className="tabular-nums font-medium">{versionRef(v)}</span> {current && <Badge tone="green">{t('outreach.detail.current')}</Badge>}
                    </td>
                    <td className="py-2 pe-3">{text.versionSource(v.source)}</td>
                    <td className="py-2 pe-3 whitespace-nowrap">{text.when(v.created_at)}</td>
                    <td className="py-2 pe-3 whitespace-nowrap">
                      <Badge tone={c.ok ? 'green' : 'red'}>{c.ok ? t('outreach.validation.valid') : t('outreach.detail.invalid')}</Badge>
                      {(c.errors > 0 || c.warnings > 0) && <span className="ms-1.5 text-xs text-foreground-muted">{t('outreach.detail.issueCounts', { errors: String(c.errors), warnings: String(c.warnings) })}</span>}
                    </td>
                    <td className="py-2 pe-3 font-mono text-xs">{v.sha256.slice(0, 8)}</td>
                    <td className="py-2 pe-4 sm:pe-5">
                      <div className="flex justify-end gap-1">
                        <IconButton icon={viewId === v.id ? EyeOff : Eye} label={viewId === v.id ? t('outreach.detail.hideVersion', { version: versionRef(v) }) : t('outreach.detail.view', { version: versionRef(v) })} onClick={() => setViewId(viewId === v.id ? null : v.id)} />
                        {canWrite && !current && !archived && (
                          <IconButton icon={CheckCircle2} label={t('outreach.detail.makeCurrent', { version: versionRef(v) })} disabled={busy === v.id} onClick={() => makeCurrent(v)} />
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {viewing && (
        <Card title={t('outreach.detail.contentOf', { version: versionRef(viewing) })}>
          <pre aria-label={t('outreach.detail.versionContent')} className="max-h-[32rem] overflow-auto rounded-lg bg-surface-secondary p-3 text-xs font-mono whitespace-pre-wrap break-words">{viewing.content}</pre>
        </Card>
      )}

      {previewing && (
        <Card title={t('outreach.preview.title')} hint={t('outreach.detail.previewHint', { version: versionRef(previewing) })}>
          <SkillPreview key={previewing.id} versionId={previewing.id} languages={languages} />
        </Card>
      )}

      {hasMeta && !adding && <AgentPanels meta={curMeta as SkillMeta} canEdit={false} />}

      <Card title={t('outreach.detail.lists')} flush>
        {!lists.length ? (
          <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">{t('outreach.detail.noLists')}</p>
        ) : (
          <ul className="divide-y divide-border-default/60">
            {lists.map(l => {
              const pinned = versions.find(v => v.id === l.pinned_version_id)
              return (
                <li key={l.id} className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate" title={l.name}>{l.name}</span>
                  <Badge>{pinned ? t('outreach.detail.pinned', { version: versionRef(pinned) }) : t('outreach.detail.followsCurrent')}</Badge>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      </>)}
    </div>
  )
}
