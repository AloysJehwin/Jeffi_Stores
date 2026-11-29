'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import DatePicker from '@/components/ui/DatePicker'
import { PERIOD_PRESETS, matchPreset, parsePeriod, presetRange, type Period } from '@/lib/overview/period'

// The trail's date range (?from&to): the kit's period presets and date pickers. No dates = the last 7 days.

export default function AuditPeriod() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const value = parsePeriod(sp.get('from'), sp.get('to'), undefined, '7d')
  const set = (p: Period) => {
    const q = new URLSearchParams(sp.toString())
    q.set('from', p.from)
    q.set('to', p.to)
    q.delete('page')
    router.push(`${pathname}?${q}`, { scroll: false })
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedControl
        ariaLabel="Period presets"
        options={PERIOD_PRESETS.map(p => ({ value: p.id, label: p.label }))}
        value={matchPreset(value)}
        onChange={id => set(presetRange(id))}
      />
      <div className="flex items-center gap-1 text-xs">
        <DatePicker aria-label="From" value={value.from} max={value.to} onChange={v => v && set({ from: v, to: value.to })} />
        <span className="text-foreground-muted">to</span>
        <DatePicker aria-label="To" value={value.to} min={value.from} onChange={v => v && set({ from: value.from, to: v })} />
      </div>
    </div>
  )
}
