import { WHATSAPP_API, makeOpsApi } from '@/components/admin/support/ops-api'

/** JSON calls against /api/admin/whatsapp/<path> (never throws; see ApiResult). */
export const waApi = makeOpsApi(WHATSAPP_API).api

/** Contact name, or the phone when the chat has no name yet. */
export const chatTitle = (c: { customer: { name: string; phone: string | null } }) => c.customer.name?.trim() || c.customer.phone || 'Unknown'
