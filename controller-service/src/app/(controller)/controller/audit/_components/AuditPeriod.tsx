'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useListNav } from '@/components/admin/kit/list-busy'
import { PeriodBar } from '@/components/admin/kit/period'
import { parsePeriod, type Period } from '@/lib/overview/period'

// The trail's date range (?from&to). No dates = the last 7 days.

export default function AuditPeriod() {
  const sp = useSearchParams()
  const router = useListNav()
  const pathname = usePathname()
  const set = (p: Period) => {
    const q = new URLSearchParams(sp.toString())
    q.set('from', p.from)
    q.set('to', p.to)
    q.delete('page')
    router.push(`${pathname}?${q}`, { scroll: false })
  }
  return <PeriodBar value={parsePeriod(sp.get('from'), sp.get('to'), undefined, '7d')} onChange={set} compare={false} />
}
