import { AsyncLocalStorage } from 'async_hooks'

interface AuditContext {
  adminId: string | null
  /** Who made a change when it isn't an admin: 'razorpay', 'delhivery', 'cron', 'customer:<id>', 'controller:<id>'. */
  actor?: string | null
  /** A controller member (controller.<root>): their entries go to controller_audit_log, never admin_audit_log. */
  controller?: { id: string; email: string } | null
}

const auditStore = new AsyncLocalStorage<AuditContext>()

export function setAuditAdminId(adminId: string | null): void {
  const existing = auditStore.getStore()
  if (existing) {
    existing.adminId = adminId
  } else {
    auditStore.enterWith({ adminId })
  }
}

/** The request is a controller member's: no admin id, and writes are recorded against controller:<id>. */
export function setAuditController(c: { id: string; email: string }): void {
  const existing = auditStore.getStore()
  if (existing) {
    existing.adminId = null
    existing.actor = `controller:${c.id}`
    existing.controller = c
  } else {
    auditStore.enterWith({ adminId: null, actor: `controller:${c.id}`, controller: c })
  }
}

export function getCurrentAuditController(): { id: string; email: string } | null {
  return auditStore.getStore()?.controller ?? null
}

export function getCurrentAuditAdminId(): string | null {
  return auditStore.getStore()?.adminId ?? null
}

export function getCurrentAuditActor(): string | null {
  return auditStore.getStore()?.actor ?? null
}

export function runWithAuditContext<T>(adminId: string | null, fn: () => Promise<T>): Promise<T> {
  return auditStore.run({ adminId }, fn)
}

/** Runs fn with its writes recorded as made by `actor` (webhooks, courier syncs). */
export function runWithAuditActor<T>(actor: string, fn: () => Promise<T>): Promise<T> {
  return auditStore.run({ adminId: getCurrentAuditAdminId(), actor }, fn)
}
