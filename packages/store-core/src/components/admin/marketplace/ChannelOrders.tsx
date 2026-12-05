'use client'

import { useCallback, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FlaskConical } from 'lucide-react'
import OrdersQueue, { type QueueConsoleData } from './OrdersQueue'
import { CHANNEL_NAME } from './queue-shared'
import { ActionButton } from '@/components/admin/kit/actions'
import { api } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { OrderChannel } from '@/lib/marketplace/types'

// A channel page's orders queue with "Create test order" (mock and sandbox modes only; the server refuses it live).
export default function ChannelOrders({ channel, base }: { channel: OrderChannel; base?: string }) {
  const [live, setLive] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const canWrite = useCanWrite(`${channel}_orders`)
  const onLoaded = useCallback((d: QueueConsoleData) => setLive(d.modes?.[channel] === 'live'), [channel])

  async function createTestOrder() {
    const r = await api<{ ok?: boolean; externalOrderId?: string; message?: string }>('/api/admin/orders/marketplace/test-order', { method: 'POST', json: { channel } })
    if (r.ok) {
      const id = r.data.externalOrderId
      const created = id ? t('marketplace.channelOrders.createdWithId', { channel: CHANNEL_NAME[channel], id }) : t('marketplace.channelOrders.created', { channel: CHANNEL_NAME[channel] })
      toast.success(r.data.message || created)
      setRefresh(n => n + 1)
    } else toast.error(r.data.error || t('marketplace.channelOrders.createFailed'))
  }

  return (
    <div className="space-y-4">
      {canWrite && !live && (
        <div className="flex justify-end">
          <ActionButton action={{ key: 'test-order', label: t('marketplace.channelOrders.createTestOrder'), icon: FlaskConical, scope: `${channel}_orders:write`, onClick: createTestOrder }} />
        </div>
      )}
      <OrdersQueue key={refresh} channel={channel} base={base} onLoaded={onLoaded} />
    </div>
  )
}
