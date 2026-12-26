'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { FileButton, fieldInputCls } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import { API, MAX_SKILL_BYTES, skillBytes, type SkillValidation } from './shared'
import { ValidationSummary } from './SkillValidationPanel'
import SkillPreview from './SkillPreview'
import AgentPanels from './AgentPanels'

const DEBOUNCE_MS = 500

/** Validates the content 500 ms after the last keystroke (POST /skills/validate). */
export function useSkillValidation(content: string) {
  const tx = useTranslations('controller.console')
  const [validation, setValidation] = useState<SkillValidation | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!content.trim()) {
      setValidation(null)
      setChecking(false)
      setError(null)
      return
    }
    setChecking(true)
    let live = true
    const t = setTimeout(async () => {
      const { ok, data } = await api<{ validation: SkillValidation }>(`${API}/skills/validate`, { method: 'POST', json: { content } })
      if (!live) return
      setChecking(false)
      if (!ok) {
        setValidation(null)
        return setError(data.error || tx('outreach.editor.validateFailed'))
      }
      setError(null)
      setValidation(data.validation)
    }, DEBOUNCE_MS)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [content, tx])
  return { validation, checking, error }
}

export type SaveResult = { ok: boolean; error?: string; validation?: SkillValidation }

/** Editor + live validation + preview. `onSave` posts the content and reports back so a 400/409 can show here. */
export default function SkillEditor({
  title, hint, content, setContent, onSave, saveLabel, canWrite, existingSlugs = [], onCancel,
}: {
  title: string
  hint?: string
  content: string
  setContent: (s: string) => void
  onSave: (content: string) => Promise<SaveResult>
  saveLabel: string
  canWrite: boolean
  existingSlugs?: string[]
  onCancel?: () => void
}) {
  const tx = useTranslations('controller.console')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const { validation, checking, error } = useSkillValidation(content)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<{ error: string; validation?: SkillValidation } | null>(null)
  const bytes = skillBytes(content)
  const tooBig = bytes > MAX_SKILL_BYTES
  const name = validation?.skill?.meta.name
  const taken = !!name && existingSlugs.includes(name)

  useEffect(() => setSaveError(null), [content])

  function pick(f: File | undefined) {
    if (!f) return
    if (f.size > MAX_SKILL_BYTES) return toast.error(tx('outreach.file.tooBig'))
    const r = new FileReader()
    r.onload = () => setContent(String(r.result ?? ''))
    r.onerror = () => toast.error(tx('outreach.file.unreadable'))
    r.readAsText(f)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function save() {
    setSaving(true)
    const res = await onSave(content)
    setSaving(false)
    if (!res.ok) setSaveError({ error: res.error || tx('outreach.editor.saveFailed'), validation: res.validation })
  }

  const canSave = canWrite && !saving && !checking && !tooBig && !!validation && validation.ok

  return (
    <div className="space-y-5 max-md:space-y-4">
    <Card
      title={title}
      hint={hint}
      action={
        <div className="flex items-center gap-2">
          {onCancel && (
            <button type="button" className={btnGhost} onClick={onCancel}>
              {tc('actions.cancel')}
            </button>
          )}
          <button type="button" className={btnPrimary} disabled={!canSave} onClick={save}>
            {saving ? tx('outreach.editor.saving') : saveLabel}
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FileButton ref={fileRef} aria-label={tx('outreach.editor.agentFile')} label={tx('outreach.file.uploadMd')} accept=".md,.markdown,.txt,text/markdown,text/plain" disabled={!canWrite} onFile={pick} />
            <span className={`ms-auto text-xs tabular-nums ${tooBig ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
              {tx('outreach.editor.sizeOfMax', { size: (bytes / 1024).toFixed(1) })}
            </span>
          </div>
          {/* i18n-ignore: front matter is code */}
          <textarea aria-label={tx('outreach.editor.agentContent')} rows={24} spellCheck={false} placeholder="---&#10;name: my-agent&#10;title: My agent&#10;---" className={`${fieldInputCls} font-mono text-xs leading-relaxed`} value={content} disabled={!canWrite} onChange={e => setContent(e.target.value)} />
          {tooBig && <p className="text-xs text-red-600 dark:text-red-400">{tx('outreach.editor.tooBig')}</p>}
          {taken && <p className="break-words text-xs text-amber-700 dark:text-amber-400">{tx('outreach.editor.nameTaken', { name: String(name) })}</p>}
          {saveError && (
            <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">
              {saveError.error}
            </p>
          )}
        </div>
        <div className="space-y-4 min-w-0">
          <ValidationSummary validation={validation} checking={checking} error={error} />
        </div>
      </div>
      {validation?.skill && (
        <div className="mt-5 border-t border-border-default pt-4">
          <SkillPreview content={content} languages={validation.skill.meta.languages} />
        </div>
      )}
    </Card>
    {validation?.skill && <AgentPanels meta={validation.skill.meta} content={content} setContent={setContent} canEdit={canWrite} />}
    </div>
  )
}
