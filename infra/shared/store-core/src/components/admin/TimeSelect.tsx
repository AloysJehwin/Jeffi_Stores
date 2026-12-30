'use client'

import type { ComponentProps } from 'react'
import AdminSelect from './AdminSelect'

const pad = (n: number) => String(n).padStart(2, '0')

// 'HH:mm' every `step` minutes; a saved value between steps stays selectable.
export function timeOptions(step = 30, current?: string) {
  const out: { value: string; label: string }[] = []
  for (let m = 0; m < 1440; m += step) {
    const v = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
    out.push({ value: v, label: v })
  }
  const cur = current?.slice(0, 5)
  if (cur && /^\d{2}:\d{2}$/.test(cur) && !out.some(o => o.value === cur)) {
    out.push({ value: cur, label: cur })
    out.sort((a, b) => a.value.localeCompare(b.value))
  }
  return out
}

type Props = Omit<ComponentProps<typeof AdminSelect>, 'options' | 'value' | 'onChange'> & {
  value: string
  onChange: (value: string) => void
  step?: number
  /** Offers "—" for no time. */
  clearable?: boolean
}

/** Time-of-day picker in the admin dropdown style; value is 'HH:mm'. */
export default function TimeSelect({ value, onChange, step = 30, clearable, ...rest }: Props) {
  const times = timeOptions(step, value)
  return <AdminSelect {...rest} value={value?.slice(0, 5) ?? ''} onChange={onChange} options={clearable ? [{ value: '', label: '—' }, ...times] : times} />
}
