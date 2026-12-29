'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import Toggle from '@/components/ui/Toggle'
import { badgeCls } from '@/components/admin/kit/tones'
import type { EditorTemplate } from '@/components/admin/messaging-templates/TemplateEditor'

// i18n-keys: controller.console.messageTemplates.publishNote.*
// i18n-keys: controller.console.messageTemplates.ownNote.*

/** False only where the service says so: the controller's own template. */
export const inStores = (i: { in_stores?: boolean }) => i.in_stores !== false

/** The mark that gives a template to every store. A saved one changes at once, a new one when it is first saved. */
export default function StoresSwitch({
  api,
  template,
  disabled,
  onChange,
}: {
  api: string
  template: EditorTemplate
  disabled?: boolean
  onChange: (id: string | undefined, on: boolean) => void
}) {
  const t = useTranslations('controller.console.messageTemplates')
  const { showToast } = useToast()
  const canWrite = useCanWrite('templates')
  const [busy, setBusy] = useState(false)
  const on = inStores(template)

  async function mark(next: boolean) {
    const { id } = template
    if (!id) return onChange(undefined, next)
    setBusy(true)
    try {
      const res = await fetch(`${api}/${id}/stores`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ in_stores: next }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(String(err?.message || err?.error || res.status))
      }
      onChange(id, next)
      showToast(t(next ? 'inStores.on' : 'inStores.off'), 'success')
    } catch (e) {
      showToast(t('saveFailed', { reason: e instanceof Error ? e.message : String(e) }), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border-default bg-surface-secondary px-3 py-2">
      <div className="min-w-0 text-sm">
        <p className="font-medium text-foreground">{t('inStores.label')}</p>
        <p className="mt-0.5 text-foreground-secondary">
          {!canWrite ? t('readOnly') : on ? t(`publishNote.${template.channel}`) : t(`ownNote.${template.channel}`)}
        </p>
      </div>
      {canWrite ? (
        <Toggle ariaLabel={t('inStores.label')} checked={on} disabled={disabled || busy} onChange={mark} />
      ) : (
        <span className={`${badgeCls('muted')} shrink-0`}>{t(on ? 'inStores.yes' : 'inStores.no')}</span>
      )}
    </div>
  )
}
