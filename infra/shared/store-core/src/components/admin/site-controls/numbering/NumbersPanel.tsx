'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Pencil } from 'lucide-react'
import {
  NUMBER_KINDS,
  activeFormat,
  legacyInvoiceFormat,
  presetsFor,
  type NumberFormat,
  type NumberKind,
  type NumberSettings,
  type NumberZone,
} from '@jeffi/api-contracts'
import { Badge } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { SectionCard } from '@/components/admin/site-controls/controls'
import Ltr from '@/components/ui/Ltr'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import NumberEditor, { problemText } from './NumberEditor'
import { NumberExplainer } from './NumberExplain'
import { example, legacyExample } from './samples'

interface Loaded {
  settings: NumberSettings | null
  invoicePrefix: string
  isIndia: boolean
  zone: NumberZone
  widened: Partial<Record<NumberKind, string>>
}

/** Site Controls › Numbers: one row per kind of entry with today's example; a row opens its editor. */
export default function NumbersPanel() {
  const canWrite = useCanWrite('settings')
  const t = useTranslations('admin.core')
  const { showToast } = useToast()
  const [data, setData] = useState<Loaded | null>(null)
  const [editing, setEditing] = useState<NumberKind | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/settings/numbering').catch(() => null)
    if (res?.ok) setData(await res.json())
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const save = async (kind: NumberKind, format: NumberFormat | null) => {
    setSaving(true)
    const res = await fetch('/api/admin/settings/numbering', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, format }),
    }).catch(() => null)
    const body = await res?.json().catch(() => null)
    setSaving(false)
    const name = t(`siteControls.numbers.kinds.${kind}`)
    if (!res?.ok) {
      const first = body?.problems?.[0]
      return showToast(first && format ? problemText(t, first, format) : body?.error || t('siteControls.toast.saveFailed'), 'error')
    }
    showToast(format ? t('siteControls.numbers.saved', { kind: name }) : t('siteControls.numbers.savedBefore', { kind: name }), 'success')
    setEditing(null)
    load()
  }

  if (!data) {
    return (
      <SectionCard title={t('siteControls.numbers.title')} description={t('siteControls.numbers.description')}>
        <p className="text-sm text-foreground-muted">{t('siteControls.numbers.reading')}</p>
      </SectionCard>
    )
  }

  const startOf = (kind: NumberKind): NumberFormat =>
    activeFormat(data.settings, kind) ?? (kind === 'invoice' ? legacyInvoiceFormat(data.invoicePrefix) : presetsFor(kind)[0].format)
  const todayOf = (kind: NumberKind) => {
    const own = activeFormat(data.settings, kind)
    return own ? example(own, data.zone) : legacyExample(kind, data.zone, data.invoicePrefix)
  }

  return (
    <div className="space-y-4">
      <SectionCard title={t('siteControls.numbers.title')} description={t('siteControls.numbers.description')}>
        <ul className="divide-y divide-border-default">
          {NUMBER_KINDS.map(kind => {
            const custom = !!activeFormat(data.settings, kind)
            const widened = data.widened[kind]
            return (
              <li key={kind} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{t(`siteControls.numbers.kinds.${kind}`)}</span>
                    <Badge tone={custom ? 'blue' : 'muted'}>{custom ? t('siteControls.numbers.ownFormat') : t('siteControls.numbers.asBefore')}</Badge>
                  </div>
                  <Ltr className="mt-0.5 block truncate font-mono text-xs text-foreground-muted">{todayOf(kind)}</Ltr>
                  {widened && <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">{t('siteControls.numbers.widened')}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(kind)}
                  aria-label={t('siteControls.numbers.edit', { kind: t(`siteControls.numbers.kinds.${kind}`) })}
                  title={t('siteControls.numbers.edit', { kind: t(`siteControls.numbers.kinds.${kind}`) })}
                  className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-md border border-border-default text-foreground-muted hover:bg-surface-muted"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </li>
            )
          })}
        </ul>
      </SectionCard>

      <SectionCard title={t('siteControls.numbers.explainTitle')} description={t('siteControls.numbers.explainDescription')}>
        <NumberExplainer />
      </SectionCard>

      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing ? t('siteControls.numbers.editTitle', { kind: t(`siteControls.numbers.kinds.${editing}`) }) : ''}
      >
        {editing && (
          <NumberEditor
            key={editing}
            kind={editing}
            start={startOf(editing)}
            zone={data.zone}
            isIndia={data.isIndia}
            custom={!!activeFormat(data.settings, editing)}
            canWrite={canWrite}
            saving={saving}
            onSave={f => save(editing, f)}
            onBackToBefore={() => save(editing, null)}
          />
        )}
      </Dialog>
    </div>
  )
}
