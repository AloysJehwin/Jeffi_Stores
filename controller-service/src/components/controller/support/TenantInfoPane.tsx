'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ExternalLink, X } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { humanize } from '@/components/admin/kit/status'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { CHANNEL_LABEL, type OwnerConversation, type Tenant360 } from '@controller/lib/owner-support/types'
import Tenant360View, { tone } from './Tenant360View'
import { TenantReloadContext } from './Tenant360Actions'

const POLL_MS = 30_000
const linkCls = 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-default px-2.5 text-xs text-foreground hover:bg-surface-secondary'

/** The right pane: who wrote in, and the store behind them (Tenant 360 with its actions). */
export default function TenantInfoPane({ conv, onClose }: { conv: OwnerConversation | null; onClose: () => void }) {
  const tenantId = conv?.tenantId ?? null
  const [data, setData] = useState<Tenant360 | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!tenantId) return
    const r = await fetch(`/api/admin/ecom/support/tenants/${tenantId}`).catch(() => null)
    if (!r?.ok) {
      setError('Could not load the store.')
      return
    }
    setError(null)
    setData((await r.json()) as Tenant360)
  }, [tenantId])

  useEffect(() => {
    setData(null)
    setError(null)
    void load()
    if (!tenantId) return
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load()
    }, POLL_MS)
    return () => clearInterval(t)
  }, [load, tenantId])

  const name = conv ? conv.ownerName || conv.contactName || conv.contactPhone || conv.contactEmail || 'Unknown contact' : ''
  const tenant = data?.tenant

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-surface">
      <div className="flex shrink-0 items-center gap-2 border-b border-border-default bg-surface-secondary px-2 py-2.5">
        <button type="button" onClick={onClose} aria-label="Close store info" className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated">
          <ArrowLeft className="h-5 w-5 lg:hidden" />
          <X className="hidden h-5 w-5 lg:block" />
        </button>
        <h2 className="text-base font-semibold text-foreground">Store info</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {conv && (
          <div className="flex flex-col items-center gap-1 border-b border-border-default px-4 py-5 text-center">
            <WaAvatar name={name} colorKey={conv.ownerId ?? conv.id} size="lg" />
            <p title={name} className="mt-2 max-w-full truncate text-base font-semibold text-foreground">{name}</p>
            <p title={[conv.contactPhone, conv.contactEmail ?? conv.ownerEmail].filter(Boolean).join(' · ')} className="max-w-full truncate text-xs text-foreground-muted">{[conv.contactPhone, conv.contactEmail ?? conv.ownerEmail].filter(Boolean).join(' · ') || CHANNEL_LABEL[conv.channel]}</p>
          </div>
        )}
        {!tenantId && <p className="p-4 text-sm text-foreground-muted">Not linked to a store yet. Link one from the conversation to see its health, billing and provisioning here.</p>}
        {tenantId && !data && !error && <p className="p-4 text-sm text-foreground-muted">Loading...</p>}
        {error && (
          <p role="alert" className="p-4 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        {tenant && data && (
          <>
            <div className="space-y-2 border-b border-border-default px-4 py-3">
              <div className="flex items-center gap-2">
                <p title={tenant.name} className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{tenant.name}</p>
                <Badge tone={tone(tenant.status)}>{humanize(tenant.status)}</Badge>
              </div>
              <p title={tenant.slug} className="truncate text-xs text-foreground-muted">{tenant.slug}</p>
              <div className="flex flex-wrap gap-1.5">
                <Link href={`/support/tenants/${tenant.id}`} className={linkCls}>
                  Tenant 360 page
                </Link>
                <Link href={`/tenants/${tenant.id}`} className={linkCls}>
                  Store detail
                </Link>
                {tenant.storeUrl && (
                  <a href={tenant.storeUrl} target="_blank" rel="noopener noreferrer" className={linkCls}>
                    Storefront <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {tenant.adminUrl && (
                  <a href={tenant.adminUrl} target="_blank" rel="noopener noreferrer" className={linkCls}>
                    Store admin <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
            <div className="p-3">
              <TenantReloadContext.Provider value={load}>
                <Tenant360View data={data} compact />
              </TenantReloadContext.Provider>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
