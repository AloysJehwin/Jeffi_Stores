import { isRecordId } from '@/lib/admin/record-id'
import { callInternalApi, type AgentAction, type ActionResult } from './shared'

/** The page's own API with the approver's session: same scope check, notice to the person and change log. */
export async function updateEnquiry(action: AgentAction, cookie: string): Promise<ActionResult> {
  const { enquiryId, patch } = action.payload ?? {}
  if (typeof enquiryId !== 'string' || !isRecordId(enquiryId) || !patch || typeof patch !== 'object') return { result: null, error: 'Invalid change' }
  const { status, assignedTo } = patch
  const r = await callInternalApi(cookie, 'PATCH', `/api/admin/enquiries/${enquiryId}`, { status, assignedTo })
  if (!r.ok) return { result: null, error: typeof r.data?.error === 'string' ? r.data.error : `Request failed (${r.status})` }
  return { result: { summary: 'Enquiry updated', enquiryId, href: `/admin/enquiries/${enquiryId}/view` }, error: null }
}
