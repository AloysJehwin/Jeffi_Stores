import { sendEmail, discord, msTeams, slack, sms, telegram } from './messaging-apps'
import { whatsapp } from './whatsapp'
import type { NodeExecutor } from './types'

// Executors of this family's new service nodes (WORKFLOW_N8N_NODES.md); nodes/index.ts spreads it.
export const MESSAGING_EXECUTORS: Record<string, NodeExecutor> = {
  whatsapp,
  sms,
  send_email: sendEmail,
  slack,
  telegram,
  discord,
  ms_teams: msTeams,
}
