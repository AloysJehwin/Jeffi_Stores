import 'server-only'
import type { NextRequest } from 'next/server'
import { controllerAudit } from '@/lib/controller-auth/audit'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import { reloadGateway } from './gateway'
import type { ProviderKind } from './model'

// Every registry write is audited (entity provider_registry) and, for AI, pushed to the gateway at once.

export async function afterWrite(
  s: ControllerSession,
  req: NextRequest,
  e: { action: 'create' | 'update' | 'delete' | 'reorder' | 'test'; kind: ProviderKind; id?: string; slug?: string; summary: string; metadata?: Record<string, unknown> }
): Promise<void> {
  await controllerAudit({
    actorId: s.userId,
    actorEmail: s.email,
    action: e.action,
    entityType: 'provider_registry',
    entityId: e.id ?? null,
    summary: e.summary,
    metadata: { kind: e.kind, ...(e.slug ? { slug: e.slug } : {}), ...e.metadata },
    request: req,
  })
  if (e.kind === 'ai' && e.action !== 'test') await reloadGateway()
}
