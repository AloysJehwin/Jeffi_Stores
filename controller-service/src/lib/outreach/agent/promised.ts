import { outreachPool } from '../db'
import { getContact } from '../contacts'
import { LINES, isLanguage } from '../prompt'
import { normalizeTurns } from '../turns'
import type { OutreachCall } from '../types'
import { promisedQuestions } from './heard'
import { askTheTeam } from './tools/team'

const PROMISED = 'On the call the agent said it would ask our team, but did not pass the question on.'

/**
 * After a call: an agent that said it would ask the team and did not (no team question on the call) sends the person's
 * words before each such promise. How many went.
 */
export async function passOnPromisedQuestions(callId: string, actor = 'outreach:agent'): Promise<number> {
  const pool = outreachPool()
  const asked = await pool.query(`SELECT 1 FROM outreach_events WHERE call_id = $1 AND kind = 'team_question' LIMIT 1`, [callId])
  if (asked.rows.length) return 0
  const r = await pool.query(`SELECT * FROM outreach_calls WHERE id = $1`, [callId])
  const call = r.rows[0] as OutreachCall | undefined
  if (!call) return 0
  // Lines from code (a failed change, the hand-over) name the team too; they are no promise of the agent's.
  const lines = LINES[isLanguage(call.language) ? call.language : 'en'] as unknown as Record<string, unknown>
  const fixed = new Set(Object.values(lines).filter((v): v is string => typeof v === 'string'))
  const questions = promisedQuestions(normalizeTurns(call.transcript), fixed)
  if (!questions.length) return 0
  const contact = await getContact(call.contact_id)
  if (!contact) return 0
  for (const words of questions) await askTheTeam({ contact, actor, call, channel: 'voice' }, PROMISED, words)
  return questions.length
}
