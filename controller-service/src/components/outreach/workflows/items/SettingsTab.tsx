'use client'

import AdminSelect from '@/components/admin/AdminSelect'
import { NumberInput, TextArea } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import type { NodeOnError, NodeRetry, NodeSettings } from '@controller/lib/outreach/workflows/types'
import { IT } from './text'

const DEFAULT_RETRY: NodeRetry = { maxAttempts: 3, delaySeconds: 1, backoff: 'fixed' }
const clamp = (v: string, min: number, max: number, dflt: number) => (v.trim() === '' || Number.isNaN(Number(v)) ? dflt : Math.min(max, Math.max(min, Math.round(Number(v)))))

function Row({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-xs font-medium text-foreground">{title}</span>
        {children}
      </div>
      {help && <p className="text-[11px] text-foreground-muted">{help}</p>}
    </div>
  )
}

/** The node's Settings tab: how it runs (NodeSettings), beside what it does. */
export default function SettingsTab({ settings, disabled, onChange, children }: { settings?: NodeSettings; disabled?: boolean; onChange: (next: NodeSettings | null) => void; children?: React.ReactNode }) {
  const s = settings ?? {}
  const put = (patch: Partial<NodeSettings>) => {
    // Unset keys leave the object, so a node with default settings stores none.
    const next = Object.fromEntries(Object.entries({ ...s, ...patch }).filter(([, v]) => v !== undefined && v !== false && v !== '')) as NodeSettings
    onChange(Object.keys(next).length ? next : null)
  }
  return (
    <div className="space-y-5" data-testid="ndv-settings">
      {children}
      <Row title={IT.alwaysOutput} help={IT.alwaysOutputHelp}>
        <Toggle label={IT.alwaysOutput} checked={!!s.alwaysOutputData} disabled={disabled} onChange={on => put({ alwaysOutputData: on || undefined })} />
      </Row>
      <Row title={IT.executeOnce} help={IT.executeOnceHelp}>
        <Toggle label={IT.executeOnce} checked={!!s.executeOnce} disabled={disabled} onChange={on => put({ executeOnce: on || undefined })} />
      </Row>
      <Row title={IT.retryOnFail} help={IT.retryOnFailHelp}>
        <Toggle label={IT.retryOnFail} checked={!!s.retry} disabled={disabled} onChange={on => put({ retry: on ? DEFAULT_RETRY : undefined })} />
      </Row>
      {s.retry && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1 text-xs text-foreground-muted">
            <span className="block">{IT.maxTries}</span>
            <NumberInput aria-label={IT.maxTries} min={2} max={10} disabled={disabled} value={s.retry.maxAttempts} onChange={e => put({ retry: { ...s.retry!, maxAttempts: clamp(e.target.value, 2, 10, 3) } })} />
          </label>
          <label className="block space-y-1 text-xs text-foreground-muted">
            <span className="block">{IT.waitBetween}</span>
            <NumberInput aria-label={IT.waitBetween} min={1} max={86400} disabled={disabled} value={s.retry.delaySeconds} onChange={e => put({ retry: { ...s.retry!, delaySeconds: clamp(e.target.value, 1, 86400, 1) } })} />
          </label>
        </div>
      )}
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-foreground">{IT.onError}</span>
        <AdminSelect
          ariaLabel={IT.onError}
          className="w-full"
          disabled={disabled}
          value={s.onError ?? 'stop'}
          onChange={v => put({ onError: v as NodeOnError })}
          options={[{ value: 'stop', label: IT.onErrorStop }, { value: 'continue', label: IT.onErrorContinue }, { value: 'errorOutput', label: IT.onErrorOutput }]}
        />
      </div>
      <label className="block space-y-1.5 text-xs font-medium text-foreground">
        <span className="block">{IT.timeout}</span>
        <NumberInput aria-label={IT.timeout} min={1} max={600} disabled={disabled} placeholder="0" value={s.timeoutSeconds ?? ''} onChange={e => put({ timeoutSeconds: e.target.value.trim() === '' ? undefined : clamp(e.target.value, 1, 600, 1) })} />
        <span className="block text-[11px] font-normal text-foreground-muted">{IT.timeoutHelp}</span>
      </label>
      <label className="block space-y-1.5 text-xs font-medium text-foreground">
        {IT.notes}
        <TextArea aria-label={IT.notes} rows={3} disabled={disabled} value={s.notes ?? ''} onChange={e => put({ notes: e.target.value })} />
        <span className="block text-[11px] font-normal text-foreground-muted">{IT.notesHelp}</span>
      </label>
    </div>
  )
}
