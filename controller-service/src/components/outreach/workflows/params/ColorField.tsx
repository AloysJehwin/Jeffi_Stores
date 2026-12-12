'use client'

import { TextInput } from '@/components/admin/kit/form'

const HEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/

/** A native colour picker beside the hex text; the stored value is the text as typed (#rrggbb or #rrggbbaa). */
export default function ColorField({ label, value, onChange, disabled }: { label: string; value: unknown; onChange: (v: string) => void; disabled?: boolean }) {
  const text = typeof value === 'string' ? value : ''
  return (
    <div className="flex items-center gap-2" data-testid="color-field">
      <input
        type="color"
        aria-label={label}
        disabled={disabled}
        value={HEX.test(text) ? text.slice(0, 7) : '#000000'}
        className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-border-secondary bg-surface p-0.5 disabled:opacity-60"
        onChange={e => onChange(text.length === 9 ? `${e.target.value}${text.slice(7)}` : e.target.value)}
      />
      <TextInput aria-label={`${label} hex`} disabled={disabled} className="font-mono" placeholder="#rrggbb" value={text} onChange={e => onChange(e.target.value)} />
    </div>
  )
}
