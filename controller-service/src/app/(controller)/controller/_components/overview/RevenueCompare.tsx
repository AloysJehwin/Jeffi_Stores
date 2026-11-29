'use client'

import { CompareArea } from '@/components/admin/dashboard'
import { formatBucket } from '@/components/admin/kit/charts'
import { rs } from '@/components/admin/kit/format'
import type { Bucket } from '@/lib/overview/period'

/** CompareArea in rupees. Client-side because its formatter is a function and formatBucket is a client export. */
export default function RevenueCompare({ series, bucket }: { series: { bucket: string; current: number; previous: number }[]; bucket: Bucket }) {
  return (
    <CompareArea
      points={series.map(p => ({ label: formatBucket(p.bucket, bucket, false), detail: formatBucket(p.bucket, bucket, true), current: p.current, previous: p.previous }))}
      format={rs}
    />
  )
}
