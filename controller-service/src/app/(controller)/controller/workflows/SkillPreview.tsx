'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, btnGhost } from '@/components/admin/kit/core'
import { fieldInputCls } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { useActionToast } from '@/components/admin/kit/toast'
import type { LlmToolSchema } from '@controller/lib/outreach/agent/types'
import { API, CHANNEL_LABEL, LANGUAGE_LABEL } from './shared'
import { useOutreachText } from './outreach-text'

type Out = { systemPrompt: string; greeting: string | null; tools: LlmToolSchema[]; language: string; validation: { ok: boolean } }

/** The exact prompt, greeting and tools the agent would get: for the editor text or a stored version. No AI call. */
export default function SkillPreview({ content, versionId, languages }: { content?: string; versionId?: string; languages: string[] }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const toast = useActionToast()
  const [channel, setChannel] = useState<'voice' | 'whatsapp' | 'follow_up'>('voice')
  const [language, setLanguage] = useState('')
  const [contactId, setContactId] = useState('')
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<Out | null>(null)

  async function run() {
    setBusy(true)
    const json = { ...(versionId ? { versionId } : { content }), channel, ...(language ? { language } : {}), ...(contactId.trim() ? { contactId: contactId.trim() } : {}) }
    const { ok, data } = await api<Out>(`${API}/skills/preview`, { method: 'POST', json })
    setBusy(false)
    if (!ok) return toast.error(data.error || tx('outreach.preview.failed'))
    setOut(data)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(out?.systemPrompt ?? '')
      toast.success(tx('outreach.preview.copied'))
    } catch {
      toast.error(tx('outreach.clipboard.failed'))
    }
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-foreground">{tx('outreach.preview.title')}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 sm:items-end">
        <label className="text-xs text-foreground-muted space-y-1">
          <span className="block">{tx('outreach.preview.channel')}</span>
          <AdminSelect ariaLabel={tx('outreach.preview.channelAria')} className="w-full" value={channel} onChange={v => setChannel(v as typeof channel)} options={Object.keys(CHANNEL_LABEL).map(k => ({ value: k, label: text.channel(k) }))} />
        </label>
        <label className="text-xs text-foreground-muted space-y-1">
          <span className="block">{tx('outreach.preview.language')}</span>
          <AdminSelect ariaLabel={tx('outreach.preview.languageAria')} className="w-full" value={language} onChange={setLanguage} options={[{ value: '', label: tx('outreach.preview.skillDefault') }, ...languages.map(l => ({ value: l, label: LANGUAGE_LABEL[l] ?? l }))]} />
        </label>
        <label className="text-xs text-foreground-muted space-y-1">
          <span className="block">{tx('outreach.preview.contactId')}</span>
          <input aria-label={tx('outreach.preview.contactIdAria')} className={fieldInputCls} placeholder={tx('outreach.preview.sampleBusiness')} value={contactId} onChange={e => setContactId(e.target.value)} />
        </label>
        <button type="button" className={btnGhost} disabled={busy} onClick={run}>
          {busy ? tx('outreach.preview.rendering') : tx('outreach.preview.run')}
        </button>
      </div>
      {out && !out.systemPrompt && <p className="text-sm text-red-600 dark:text-red-400">{tx('outreach.preview.doesNotParse')}</p>}
      {out?.systemPrompt && (
        <div className="space-y-3">
          {out.greeting && (
            <div>
              <div className="text-xs text-foreground-muted mb-1">{tx('outreach.preview.greeting')}</div>
              <p className="break-words rounded-lg bg-surface-secondary p-2 text-sm">{out.greeting}</p>
            </div>
          )}
          <div>
            <div className="text-xs text-foreground-muted mb-1">{tx('outreach.preview.tools', { count: String(out.tools.length) })}</div>
            {!out.tools.length ? (
              <p className="text-sm text-foreground-muted">{tx('outreach.preview.noTools')}</p>
            ) : (
              <ul className="space-y-1">
                {out.tools.map(t => (
                  <li key={t.name}>
                    <details className="text-sm">
                      <summary className="cursor-pointer font-mono text-xs max-md:relative max-md:hit-44" title={t.description}>{t.name}</summary>
                      <p className="mt-1 text-xs text-foreground-muted">{t.description}</p>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs text-foreground-muted">{tx('outreach.preview.systemPrompt')}</span>
              <button type="button" className={btnGhost} onClick={copy}>
                {tx('outreach.clipboard.copy')}
              </button>
            </div>
            <pre aria-label={tx('outreach.preview.systemPrompt')} className="max-h-96 overflow-auto rounded-lg bg-surface-secondary p-3 text-xs font-mono whitespace-pre-wrap break-words">{out.systemPrompt}</pre>
          </div>
        </div>
      )}
    </div>
  )
}
