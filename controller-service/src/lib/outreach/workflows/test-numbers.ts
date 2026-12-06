import { normalizePhone } from '../phone'
import { isTestNumber } from './recipient'
import type { NodeContext } from './nodes/types'
import type { WorkflowSettings } from './types'

/**
 * A test number: on the workflow's own list (settings.testNumbers) or the program's shared one (Executions › Settings).
 * Its runs skip every limit: the calling window, call and message caps, quotas, flow.dedupe, run admission and the
 * lead-status and opt-out blocks.
 */
export async function isTestRecipient(phone: string | null | undefined, settings?: WorkflowSettings | null): Promise<boolean> {
  const e164 = phone ? normalizePhone(phone) : null
  if (!e164) return false
  if ((settings?.testNumbers ?? []).includes(e164)) return true
  try {
    return !!(await isTestNumber(e164))
  } catch {
    return false
  }
}

/** For a node that reaches `phone`: the run's own recipient is already known, another number is looked up. */
export const nodeTestRecipient = (ctx: Pick<NodeContext, 'contact' | 'testRecipient' | 'workflow'>, phone: string | null | undefined): Promise<boolean> =>
  phone && phone === ctx.contact.phone ? Promise.resolve(!!ctx.testRecipient) : isTestRecipient(phone, { testNumbers: ctx.workflow.testNumbers })
