'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { TextInput } from '@/components/admin/kit/form'

/** Free-text labels as removable chips; Enter or a comma adds one. */
export default function LabelsField({ value, onChange, disabled, label }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean; label: string }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const t = draft.trim()
    if (t && !value.includes(t)) onChange([...value, t])
    setDraft('')
  }
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map(l => (
            <span key={l} className="inline-flex h-control items-center gap-1.5 rounded-lg bg-surface-secondary px-3 text-sm text-foreground">
              {l}
              {!disabled && (
                <button type="button" aria-label={`Remove ${l}`} className="text-foreground-muted hover:text-foreground" onClick={() => onChange(value.filter(x => x !== l))}>
                  <X size={14} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <TextInput
        aria-label={`Add to ${label}`}
        placeholder="Type and press Enter"
        disabled={disabled}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            add()
          }
        }}
        onBlur={add}
      />
    </div>
  )
}
