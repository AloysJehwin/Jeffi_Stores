import Link from 'next/link'
import { Cloud } from 'lucide-react'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import type { CloudView } from '@controller/lib/infrastructure/load'
import { inrWhole } from './format'

const STATUS: Record<CloudView['status'], { label: string; tone: Tone }> = {
  healthy: { label: 'Healthy', tone: 'green' },
  degraded: { label: 'Degraded', tone: 'amber' },
  no_nodes: { label: 'No nodes', tone: 'muted' },
  unknown: { label: 'Unknown', tone: 'muted' },
}

/** One card per cloud: account, regions, node health, stores and month-to-date cost where the DB has it. */
export default function CloudsPanel({ clouds }: { clouds: CloudView[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {clouds.map(c => (
        <Card
          key={c.id}
          title={
            <span className="inline-flex items-center gap-2">
              <Cloud className="h-4 w-4 text-accent-500" />
              {c.label}
            </span>
          }
          action={<span className={badgeCls(STATUS[c.status].tone)}>{STATUS[c.status].label}</span>}
        >
          <p className="mb-4 text-sm text-foreground-muted">{c.runs}</p>
          <Fields cols={2}>
            <Field label={c.account.label} value={c.account.value ?? <span className="text-foreground-muted">Not recorded</span>} mono={!!c.account.value} copy={c.account.value ?? undefined} />
            <Field label="Regions" value={c.regions.length ? c.regions.join(', ') : '—'} />
            <Field label="Nodes" value={c.nodes ? `${c.nodes.ready} of ${c.nodes.total} ready` : '—'} hint={c.statusNote} />
            <Field
              label="Stores"
              value={
                c.stores ? (
                  <Link href={`/infrastructure?tab=stores`} className="text-accent-600 hover:underline">
                    {c.stores}
                  </Link>
                ) : (
                  '0'
                )
              }
            />
            <Field label="Cost this month" value={c.mtd.inr == null ? '—' : inrWhole(c.mtd.inr)} hint={c.mtd.note} span={2} />
          </Fields>
        </Card>
      ))}
    </div>
  )
}
