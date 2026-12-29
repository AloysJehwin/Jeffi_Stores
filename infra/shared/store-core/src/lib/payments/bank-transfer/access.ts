import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope, type AdminJWTPayload } from '@/lib/auth/jwt'
import { currentTenantPlanGate } from '@/lib/auth/plan-gate'
import { getStoreRegion } from '@/lib/region/store-region-server'

// Who confirms the payments shoppers record (bank transfer, PayPal, Wise…): financial:read sees them, financial:write
// decides. A store abroad can be paid no other way, so where its plan doesn't sell those scopes its order staff do it.

/** Whether orders:* stands in for financial:* here. Never in India, nor when the store's plan can't be read. */
export async function orderStaffConfirm(): Promise<boolean> {
  if ((await getStoreRegion()).isIndia) return false
  const gate = await currentTenantPlanGate('financial:write').catch(() => null)
  return !!gate && !gate.allowed && gate.plan !== 'unknown'
}

/** `admin` is requireAdminScope's answer for financial:<action>. Where order staff confirm, a refusal is asked again with orders:<action>. */
export async function orOrderStaff(
  request: NextRequest,
  action: 'read' | 'write',
  admin: AdminJWTPayload | NextResponse
): Promise<AdminJWTPayload | NextResponse> {
  if (!(admin instanceof NextResponse) || admin.status !== 403 || !(await orderStaffConfirm())) return admin
  return requireAdminScope(request, `orders:${action}`)
}
