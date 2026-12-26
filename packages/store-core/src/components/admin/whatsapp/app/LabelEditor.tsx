'use client'

import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslations } from 'next-intl'

/** Chat labels as chips with an inline add field (suggestions from the store's other labels). `onChange` gets the new list. */
export default function LabelEditor({ labels, suggestions = [], disabled, onChange }: { labels: string[]; suggestions?: string[]; disabled?: boolean; onChange: (next: string[]) => void | Promise<void> }) {
  const t = useTranslations('admin.customers')
  const [draft, setDraft] = useState('')
  const add = (raw: string) => {
    const v = raw.trim().slice(0, 24)
    setDraft('')
    if (!v || labels.some(l => l.toLowerCase() === v.toLowerCase()) || labels.length >= 10) return
    void onChange([...labels, v])
  }
  const options = suggestions.filter(s => !labels.some(l => l.toLowerCase() === s.toLowerCase()) && (!draft || s.toLowerCase().includes(draft.toLowerCase()))).slice(0, 6)
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {labels.map(l => (
          <span key={l} className="inline-flex h-6 items-center gap-1 rounded-full bg-primary-500/10 ps-2.5 pe-1 text-xs font-medium text-primary-700 dark:text-primary-300 whitespace-nowrap">
            {l}
            {!disabled && (
              <button type="button" aria-label={t('waApp.labels.remove', { label: l })} onClick={() => onChange(labels.filter(x => x !== l))} className="flex h-4 w-4 items-center justify-center rounded-full hover:bg-primary-500/20">
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}
        {!labels.length && disabled && <span className="text-xs text-foreground-muted">{t('waApp.labels.none')}</span>}
      </div>
      {!disabled && (
        <div className="mt-2">
          <div className="relative flex items-center">
            <Plus className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-foreground-muted" />
            <input
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  add(draft)
                }
              }}
              maxLength={24}
              aria-label={t('waApp.labels.add')}
              placeholder={t('waApp.labels.add')}
              className="h-control w-full rounded-lg border border-border-default bg-surface ps-8 pe-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400"
            />
          </div>
          {options.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {options.map(o => (
                <button key={o} type="button" onClick={() => add(o)} className="h-6 rounded-full border border-border-default px-2.5 text-xs text-foreground-secondary hover:bg-surface-secondary whitespace-nowrap max-md:relative max-md:hit-44">
                  {o}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
