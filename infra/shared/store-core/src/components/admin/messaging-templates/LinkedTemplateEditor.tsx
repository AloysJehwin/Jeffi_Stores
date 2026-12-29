'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import TemplateEditor, { toEditorTemplate, type EditorTemplate } from './TemplateEditor'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'

const API = '/api/admin/messaging-templates'

/**
 * The Templates-page editor, embedded in a campaign / Messaging send and bound to one library template.
 * A standard template is read-only here (make your own copy to change it); an edit here and an edit on the Templates page are the same edit.
 */
export default function LinkedTemplateEditor({
  channel,
  slug,
  currentKind,
  campaignKind,
  variableNames,
  onMirror,
  onCopied,
}: {
  channel: 'email' | 'sms' | 'whatsapp'
  slug: string
  /** The campaign doing the editing (excluded from the "also used by" count). */
  currentKind?: string
  /** Campaign kind whose variables the template must keep using. */
  campaignKind?: string | null
  /** Variables the host fills (offered in the editor's insert menu). */
  variableNames?: string[]
  /** Called with the template on load and on every edit (the host's preview reads it). */
  onMirror?: (t: EditorTemplate) => void
  /** Called with the slug of the store's own copy of a standard template, so the host can link it. */
  onCopied?: (slug: string) => void
}) {
  const t = useTranslations('admin.customers')
  const { showToast } = useToast()
  const canWrite = useCanWrite('templates:write')
  const [value, setValue] = useState<EditorTemplate | null>(null)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [usedBy, setUsedBy] = useState<string[]>([])
  const [standard, setStandard] = useState(false)
  const [copying, setCopying] = useState(false)

  useEffect(() => {
    let live = true
    setValue(null)
    setMissing(false)
    setStandard(false)
    fetch(`${API}/${channel}/${encodeURIComponent(slug)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(a => {
        if (!live) return
        if (!a) {
          setMissing(true)
          return
        }
        const loaded = toEditorTemplate(a)
        setStandard(!!a.standard)
        setValue(loaded)
        onMirror?.(loaded)
      })
      .catch(() => live && setMissing(true))
    fetch('/api/admin/campaigns?limit=500')
      .then(r => (r.ok ? r.json() : { campaigns: [] }))
      .then(d => {
        if (!live) return
        const col =
          channel === 'email' ? 'email_template_slug' : channel === 'sms' ? 'sms_template_slug' : 'wa_template_slug'
        setUsedBy(
          (d.campaigns ?? []).filter((c: any) => c[col] === slug && c.kind !== currentKind).map((c: any) => c.name)
        )
      })
      .catch(() => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, slug, currentKind])

  async function save(): Promise<EditorTemplate | null> {
    if (!value?.id) return null
    setSaving(true)
    try {
      const r = await fetch(`${API}/${value.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...value, languages: undefined, publish: true }),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        showToast(
          err?.error === 'standard_template'
            ? err.message || t('templates.linked.standardManaged')
            : t('templates.linked.notSaved', { reason: String(err?.message || err?.error || r.status) }),
          'error'
        )
        return null
      }
      const saved = toEditorTemplate(await r.json())
      setValue(saved)
      onMirror?.(saved)
      showToast(t('templates.linked.saved'), 'success')
      return saved
    } finally {
      setSaving(false)
    }
  }

  async function makeCopy() {
    if (!value) return
    setCopying(true)
    try {
      const copySlug = `${slug}-copy-${Math.random().toString(36).slice(2, 6)}`
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...value,
          id: undefined,
          slug: copySlug,
          // Saved as the copy's name, so not translated.
          name: `${value.name || slug} (copy)`, // i18n-ignore
          languages: undefined,
          approval_status: null,
          aws_approval_status: null,
          needs_resubmission: false,
          dlt_template_id: null,
          publish: true,
        }),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        showToast(t('templates.linked.copyFailed', { reason: String(err?.message || err?.error || r.status) }), 'error')
        return
      }
      showToast(t('templates.linked.copied', { slug: copySlug }), 'success')
      onCopied?.(copySlug)
    } finally {
      setCopying(false)
    }
  }

  if (missing)
    return <p className="text-xs text-red-600">{t('templates.linked.missing')}</p>
  if (!value) return <div className="h-40 rounded-lg bg-surface-secondary animate-pulse" />
  if (!canWrite)
    return (
      <p className="text-xs text-foreground-muted">
        {t('templates.linked.readOnly')}
      </p>
    )

  if (standard)
    return (
      <TemplateEditor
        embedded
        readOnly
        campaignKind={campaignKind}
        variableNames={variableNames}
        value={value}
        apiBase={API}
        onChange={() => {}}
        onSave={async () => null}
        banner={
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs text-foreground-secondary">
            <span>{t('templates.linked.standardNote')}</span>
            <button
              type="button"
              onClick={makeCopy}
              disabled={copying}
              className="h-control rounded-lg border border-border-default px-3 whitespace-nowrap font-medium text-foreground hover:bg-surface-secondary disabled:opacity-60"
            >
              {copying ? t('templates.linked.copying') : t('templates.linked.makeCopy')}
            </button>
          </div>
        }
      />
    )

  return (
    <div className="space-y-2">
      {usedBy.length > 0 && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400">
          {usedBy.length > 3
            ? t('templates.linked.usedByMore', { names: usedBy.slice(0, 3).join(', '), n: formatNumber(usedBy.length - 3) })
            : t('templates.linked.usedBy', { names: usedBy.join(', ') })}
        </p>
      )}
      <TemplateEditor
        embedded
        campaignKind={campaignKind}
        variableNames={variableNames}
        value={value}
        apiBase={API}
        onChange={next => {
          setValue(next)
          onMirror?.(next)
        }}
        onSave={save}
        saving={saving}
      />
    </div>
  )
}
