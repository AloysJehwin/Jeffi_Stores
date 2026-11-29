'use client'

import { useCallback, useState } from 'react'
import { FlaskConical } from 'lucide-react'
import OrdersQueue, { type QueueConsoleData } from '@/components/admin/marketplace/OrdersQueue'
import { CHANNEL_NAME, type QueueChannel } from '@/components/admin/marketplace/queue-shared'
import { ActionButton } from '@/components/admin/kit/actions'
import { api } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ORDER_CHANNELS } from '@/lib/marketplace/types'
import type { ChannelCounts } from '@/lib/marketplace/fulfilment-contract'

// Orders -> Marketplace: every marketplace order in one queue, filtered by channel.

const OPEN_BUCKETS = ['new', 'to_pack', 'rtd'] as const
const FILTERS: { id: QueueChannel; label: string }[] = [{ id: 'all', label: 'All' }, ...ORDER_CHANNELS.map(c => ({ id: c as QueueChannel, label: CHANNEL_NAME[c] }))]

function openCount(counts: ChannelCounts | undefined, channel: QueueChannel): number | null {
  if (!counts) return null
  const chans = channel === 'all' ? ORDER_CHANNELS : [channel]
  return chans.reduce((sum, c) => sum + OPEN_BUCKETS.reduce((s, b) => s + (counts[c]?.[b] ?? 0), 0), 0)
}

export default function MarketplaceOrdersPanel() {
  const [channel, setChannel] = useState<QueueChannel>('all')
  const [data, setData] = useState<Pick<QueueConsoleData, 'channelCounts' | 'modes'>>({})
  const [refresh, setRefresh] = useState(0)
  const toast = useActionToast()
  const onLoaded = useCallback((d: QueueConsoleData) => setData({ channelCounts: d.channelCounts, modes: d.modes }), [])

  // Test orders only make sense off the live marketplace; the server refuses them on a live channel.
  const canWriteOrders = useCanWrite('orders')
  const testable = canWriteOrders && channel !== 'all' && data.modes?.[channel] !== 'live'

  async function createTestOrder() {
    if (channel === 'all') return
    const r = await api<{ ok?: boolean; externalOrderId?: string; message?: string }>('/api/admin/orders/marketplace/test-order', { method: 'POST', json: { channel } })
    if (r.ok) {
      toast.success(r.data.message || `Test ${CHANNEL_NAME[channel]} order created${r.data.externalOrderId ? `: ${r.data.externalOrderId}` : ''}.`)
      setRefresh(n => n + 1)
    } else toast.error(r.data.error || 'Could not create the test order')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Marketplace channel">
          {FILTERS.map(f => {
            const active = f.id === channel
            const n = openCount(data.channelCounts, f.id)
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setChannel(f.id)}
                title={n == null ? undefined : `${n} to act on (new, to pack, ready to dispatch)`}
                className={`control-sm shrink-0 border ${active ? 'border-accent-500 bg-accent-500/10 text-accent-600 dark:text-accent-400' : 'border-border-default text-foreground-muted hover:text-foreground'}`}
              >
                {f.label}
                {n != null && <span className="ml-1.5 tabular-nums text-xs opacity-80">{n}</span>}
              </button>
            )
          })}
        </div>
        {testable && (
          <ActionButton action={{ key: 'test-order', label: 'Create test order', icon: FlaskConical, scope: `${channel}_orders:write`, onClick: createTestOrder }} />
        )}
      </div>
      <OrdersQueue key={refresh} channel={channel} base="/api/admin/orders/marketplace" onLoaded={onLoaded} />
    </div>
  )
}
