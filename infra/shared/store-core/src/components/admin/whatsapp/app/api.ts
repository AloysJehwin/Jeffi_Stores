import { WHATSAPP_API, makeOpsApi } from '@/components/admin/support/ops-api'

/** JSON calls against /api/admin/whatsapp/<path> (never throws; see ApiResult). */
export const waApi = makeOpsApi(WHATSAPP_API).api

/** Contact name, or the phone when the chat has no name yet. `unknown` is the caller's translated word. */
export const chatTitle = (c: { customer: { name: string; phone: string | null } }, unknown = 'Unknown') => c.customer.name?.trim() || c.customer.phone || unknown
