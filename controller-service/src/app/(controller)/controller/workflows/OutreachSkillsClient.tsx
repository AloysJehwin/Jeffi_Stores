'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Eye } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { FileButton } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import Toggle from '@/components/ui/Toggle'
import { useActionToast } from '@/components/admin/kit/toast'
import { AGENT_STATUS_TONE, API, MAX_SKILL_BYTES, type SkillSummary, type SkillValidation, type SkillVersionRow } from './shared'
import { useOutreachText } from './outreach-text'
import SkillEditor, { type SaveResult } from './SkillEditor'
import SkillDetail from './SkillDetail'
import SkillCatalog from './SkillCatalog'
import SkillTemplates, { type Template } from './SkillTemplates'
import Ltr from '@/components/ui/Ltr'

type Listing = { skills: SkillSummary[]; builtins: Template[]; defaultSkillId: string | null }

// A new agent starts for a business lead; set audience: owner for a store owner. Shopper agents belong to each store's admin panel.
export const BLANK = `---
name: my-agent
title: My agent
description: What this agent does in one line.
audience: lead
flow: whatsapp_only
channels: [whatsapp]
tools:
  whatsapp: [getLead, logOutcome]
---

You are chatting with {{owner}} of {{business}}. Say why you are writing.

## WhatsApp
Keep it short: one question at a time. Call logOutcome when the conversation is done, and never say something was done unless the tool returned ok.
`

function download(b: Template) {
  const url = URL.createObjectURL(new Blob([b.content], { type: 'text/markdown' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${b.slug}.md`
  a.click()
  URL.revokeObjectURL(url)
}

// The open agent lives in ?skill=<id> so a reload or a shared link lands on it.
const setSkillParam = (id: string | null) => {
  try {
    const u = new URL(window.location.href)
    if (id) u.searchParams.set('skill', id)
    else u.searchParams.delete('skill')
    window.history.replaceState(null, '', u)
  } catch {
    /* no URL to update */
  }
}

export default function OutreachSkillsClient() {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const text = useOutreachText()
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const sp = useSearchParams()
  const fileRef = useRef<HTMLInputElement>(null)
  const [data, setData] = useState<Listing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [openId, setOpenId] = useState<string | null>(sp?.get('skill') || null)
  const [chooser, setChooser] = useState(false)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState('')

  const load = useCallback(async () => {
    const { ok, data: d } = await api<Listing>(`${API}/skills?program=showcase-offer&archived=1`)
    if (!ok) return setError(d.error || t('outreach.skills.loadFailed'))
    setError(null)
    setData(d)
  }, [t])
  useEffect(() => {
    load()
  }, [load])

  const open = (id: string | null) => {
    setOpenId(id)
    setSkillParam(id)
  }

  async function create(content: string): Promise<SaveResult> {
    const { ok, data: d } = await api<{ skill: SkillSummary; version: SkillVersionRow; validation: SkillValidation }>(`${API}/skills`, { method: 'POST', json: { content } })
    if (!ok) return { ok: false, error: d.error, validation: d.validation }
    toast.success(t('outreach.skills.created', { title: d.skill.title }))
    setCreating(false)
    setDraft('')
    await load()
    open(d.skill.id)
    return { ok: true }
  }

  const startNew = (content = BLANK) => {
    setDraft(content)
    setChooser(false)
    setCreating(true)
    open(null)
  }

  function pickFile(f: File | undefined) {
    if (!f) return
    if (f.size > MAX_SKILL_BYTES) return toast.error(t('outreach.file.tooBig'))
    const r = new FileReader()
    r.onload = () => startNew(String(r.result ?? ''))
    r.onerror = () => toast.error(t('outreach.file.unreadable'))
    r.readAsText(f)
    if (fileRef.current) fileRef.current.value = ''
  }

  if (error) return <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!data) return <div className="h-48 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />
  const slugs = data.skills.map(s => s.slug)

  if (openId && !creating)
    return (
      <div className="space-y-5 max-md:space-y-4">
        <SkillDetail key={openId} id={openId} existingSlugs={slugs} onBack={() => open(null)} onChanged={load} />
      </div>
    )

  const active = data.skills.filter(s => !s.archived_at)
  const archivedCount = data.skills.length - active.length
  const rows = showArchived ? data.skills : active

  return (
    <div className="space-y-5 max-md:space-y-4">
      {creating ? (
        <SkillEditor
          title={t('outreach.skills.newAgent')}
          hint={t('outreach.skills.newAgentHint')}
          content={draft}
          setContent={setDraft}
          onSave={create}
          saveLabel={t('outreach.skills.createAgent')}
          canWrite={canWrite}
          existingSlugs={slugs}
          onCancel={() => setCreating(false)}
        />
      ) : (
        <Card
          title={t('outreach.skills.title')}
          hint={t('outreach.skills.hint')}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {archivedCount > 0 && (
                <div className="flex h-control items-center">
                  <Toggle size="sm" checked={showArchived} onChange={setShowArchived} label={t('outreach.skills.showArchived', { count: String(archivedCount) })} />
                </div>
              )}
              <button type="button" className={btnPrimary} disabled={!canWrite} aria-expanded={chooser} onClick={() => setChooser(c => !c)}>
                {t('outreach.skills.newAgent')}
              </button>
            </div>
          }
          flush
        >
          {!rows.length ? (
            <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">{t('outreach.skills.empty')}</p>
          ) : (
            <ul className="divide-y divide-border-default/60">
              {rows.map(s => (
                <li key={s.id} className="px-4 sm:px-5 py-3 flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground truncate" title={s.title}>{s.title}</span>
                      <Badge tone={AGENT_STATUS_TONE[s.status]}>{text.agentStatus(s.status)}</Badge>
                      <Badge tone="blue">{text.audience(s.audience)}</Badge>
                      {s.purpose === 'promotional' && <Badge tone="amber">{text.purpose('promotional')}</Badge>}
                      {s.is_default && <Badge tone="green">{t('outreach.skills.default')}</Badge>}
                      {s.archived_at && <Badge tone="amber">{t('outreach.skills.archived')}</Badge>}
                    </div>
                    {s.description && <div className="text-xs text-foreground-muted truncate" title={s.description}>{s.description}</div>}
                    <div className="text-xs text-foreground-muted">
                      <span className="font-mono"><Ltr>{s.slug}</Ltr></span>
                      {` · ${t('outreach.skills.triggerMeta', { trigger: text.trigger(s.trigger_event) })}`}
                      {s.flow ? ` · ${text.flow(s.flow)}` : ''}
                      {s.channels.length ? ` · ${s.channels.map(text.channel).join(', ')}` : ''}
                      {s.current_version ? ` · v${s.current_version}` : ''}
                      {` · ${t('outreach.skills.updated', { date: text.when(s.updated_at) })}`}
                    </div>
                  </div>
                  <IconButton icon={Eye} label={t('outreach.skills.open', { title: s.title })} onClick={() => open(s.id)} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {chooser && !creating && (
        <Card title={t('outreach.skills.newAgent')} hint={t('outreach.skills.chooserHint')}>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btnGhost} disabled={!canWrite} onClick={() => startNew()}>
                {t('outreach.skills.startBlank')}
              </button>
              <FileButton ref={fileRef} aria-label={t('outreach.skills.uploadFile')} label={t('outreach.file.uploadMd')} accept=".md,.markdown,.txt,text/markdown,text/plain" disabled={!canWrite} onFile={pickFile} />
              <button type="button" className={btnGhost} onClick={() => setChooser(false)}>
                {tc('actions.close')}
              </button>
            </div>
            <SkillTemplates templates={data.builtins} canWrite={canWrite} onUse={tpl => startNew(tpl.content)} onDownload={download} />
          </div>
        </Card>
      )}

      {!creating && <SkillCatalog />}
    </div>
  )
}
