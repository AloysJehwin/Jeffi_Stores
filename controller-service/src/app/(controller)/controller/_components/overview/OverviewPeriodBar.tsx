'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useHoldListBusy } from '@/components/admin/kit/list-busy'
import { PeriodBar, usePeriod } from '@/components/admin/kit/period'

/** The kit period bar (presets, dates, the comparison span) kept in ?from&to; Refresh re-runs the sections. */
export default function OverviewPeriodBar() {
  const [period, setPeriod] = usePeriod()
  const router = useRouter()
  const [pending, start] = useTransition()
  useHoldListBusy(pending)
  return <PeriodBar value={period} onChange={p => start(() => setPeriod(p))} onRefresh={() => start(() => router.refresh())} busy={pending} />
}
