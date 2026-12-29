import { createHash } from 'node:crypto'
import { recordEvent } from '../../events'
import { nameOf } from '../../lead-facts'
import { istStamp } from '../../prompt'
import { maskPhone } from '../guards'
import type { ToolContext, ToolResult } from '../types'

// What an agent leaves with the team: somebody it handed over, or a question the conversation goes on after.

/**
 * Puts a hand-off or a question in front of the team: a store owner's in the owner inbox, where staff answer owners, anyone
 * else's in the bell. Never fails the call it came from.
 */
export async function tellTeam({ contact, call }: Pick<ToolContext, 'contact' | 'call'>, kind: 'handoff' | 'question', text: string): Promise<void> {
  const question = kind === 'question'
  try {
    if (contact.kind === 'owner') {
      const [{ ownerRefOf }, { raiseOwnerTicket }] = await Promise.all([import('../../owners/ref'), import('../../owners/state')])
      const ref = ownerRefOf(contact)
      if (!ref) return
      await raiseOwnerTicket({ ...ref, phone: contact.phone, name: contact.owner_name, summary: `${question ? 'Asked on a call' : 'Handed off by the outreach agent'}: ${text}` })
      return
    }
    const { createAdminNotification } = await import('@/lib/shared/admin-notify')
    const who = nameOf(contact) || contact.owner_name || maskPhone(contact.phone)
    // One unread bell per contact for a hand-off, one per question.
    const id = question ? `${call?.id ?? contact.id}:${createHash('sha256').update(text.toLowerCase()).digest('hex').slice(0, 12)}` : contact.id
    await createAdminNotification({
      type: question ? 'outreach_question' : 'outreach_handoff',
      category: 'support',
      title: question ? `Question on a call: ${who}` : `Handed to the team: ${who}`,
      message: question ? `${text} They are waiting for our answer.` : text,
      link: call && !question ? `/outreach/calls/${call.id}` : `/workflows/contacts/${contact.id}`,
      entityType: question ? 'outreach_question' : 'outreach_contact',
      entityId: id,
      severity: 'warning',
    })
  } catch (e) {
    console.error(`[outreach] telling the team about a ${kind} failed for contact ${contact.id}:`, (e as Error)?.message)
  }
}

/** Keeps something for the team to answer on the contact, and shows it to them; `words`: the person's own, as said. */
export async function askTheTeam({ contact, actor, call = null, run, channel }: Pick<ToolContext, 'contact' | 'actor'> & Partial<Pick<ToolContext, 'call' | 'run' | 'channel'>>, question: string, words?: string): Promise<void> {
  await recordEvent(contact.id, 'team_question', { callId: call?.id ?? null, actor, data: { question, ...(words ? { words } : {}), channel: channel ?? null, runId: run?.id ?? null } })
  await tellTeam({ contact, call }, 'question', words ? `${question} Their words: "${words}".` : question)
}

const CARRY_ON = 'The team has the question. If you have not said so yet, tell them in a few words that our team will check and get back to them. Then carry on where you were; do not end the call.'
export const teamHasIt = (): ToolResult => ({ ok: true, data: { recorded: true, next: CARRY_ON } })

/** A question the agent cannot answer: the team gets it, and the call goes on. */
export async function leaveQuestion(ctx: ToolContext, question: string, words?: string): Promise<ToolResult> {
  await askTheTeam(ctx, question, words)
  return teamHasIt()
}

/** For the team, when no agent rings them back. */
export const wantsCall = (when: Date | string): string => `They want a call back: ${typeof when === 'string' ? when : istStamp(when)}.`
