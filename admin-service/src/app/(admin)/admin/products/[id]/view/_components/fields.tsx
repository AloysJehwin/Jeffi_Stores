import type { ReactNode } from 'react'
import { Field } from '@/components/admin/kit'

/** Kit Fields, two-up on a phone as well: these groups hold many short values. */
export function FieldGrid({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-3 xl:grid-cols-4">{children}</dl>
}

/** Kit Field that is left out when it has no value (the product page hides unset attributes). `wide` takes the full row. */
export function Row({ label, value, mono, wide }: { label: string; value?: any; mono?: boolean; wide?: boolean }) {
  if (value == null || value === '' || value === false) return null
  const field = <Field label={label} value={value} mono={mono} />
  return wide ? <div className="col-span-full min-w-0">{field}</div> : field
}
