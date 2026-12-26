import type { ReactNode } from 'react'
import { FormField, TextInput } from '@/components/admin/kit'

/** A whole number, kept as typed (form-state.ts): type="number" would hand over a slip as an empty field. */
export function NumberField({ id, label, hint, error, value, onChange }: { id: string; label: string; hint?: string; error?: ReactNode; value: string; onChange: (typed: string) => void }) {
  return (
    <FormField label={label} htmlFor={id} hint={hint} error={error}>
      <TextInput id={id} inputMode="numeric" autoComplete="off" value={value} aria-invalid={!!error} onChange={e => onChange(e.target.value)} className="tabular-nums" />
    </FormField>
  )
}
