import type { ToolDef } from '../../agent/types'
import { errText } from './shared'
import type { NodeExecutor } from './types'

const CHANNELS = ['any', 'whatsapp', 'sms', 'call'] as const

/**
 * Whether the contact may be reached, from the rules the engine and the tools already enforce (contactGate for opt-out
 * and suppression, mayReach for live outreach or a test number, inCallingWindow for calls to all but test numbers, the shopper's consent for
 * WhatsApp). Nothing is sent and nothing changes; the first reason is in the output for a branch or a note.
 */
export const contactCheck: NodeExecutor = {
  async execute(ctx) {
    const c = ctx.contact
    const asked = String(ctx.config.channel ?? 'any')
    const channel = (CHANNELS as readonly string[]).includes(asked) ? asked : 'any'
    const reasons: string[] = []
    // A test number is reachable whatever its status, consent or the hour.
    if (ctx.testRecipient) return { kind: 'next', port: 'ok', output: { ok: true, blocked: false, channel, reason: null, reasons, testNumber: true } }
    try {
      const { contactGate } = await import('../../agent/guards')
      const gate = await contactGate(c, { name: 'workflow.check', effect: 'send' } as unknown as ToolDef)
      if (gate) reasons.push(gate)
      if (c.handoff_at) reasons.push('handed_off')

      const [{ getProgramState }, { settingsProgram }, { mayReach, isTestNumber }] = await Promise.all([import('../../program-state'), import('../../agent/runtime'), import('../../reach')])
      const state = await getProgramState(settingsProgram(c)).catch(() => null)
      if (!mayReach(state, c.phone)) reasons.push('program_disabled')

      if (channel === 'whatsapp' && !c.consent_whatsapp_at) {
        let optedIn = false
        if (c.kind === 'shopper' || ctx.config.from === 'store') {
          const { shopperConsent } = await import('../../agent/store')
          optedIn = (await shopperConsent(c.phone).catch(() => null))?.whatsappOptIn === true
        }
        if (!optedIn) reasons.push('no_whatsapp_consent')
      }
      // SMS and calls ask after the whole number: any contact of it on the DND list stops them.
      if ((channel === 'sms' || channel === 'call') && (await (await import('../../dnd-checked')).onDndList(c))) reasons.push('dnd')
      if (channel === 'call') {
        const { inCallingWindow } = await import('../../worker')
        if (!inCallingWindow(ctx.now, state) && !isTestNumber(state, c.phone)) reasons.push('outside_calling_window')
      }
    } catch (e) {
      // A check that could not run is not a green light.
      reasons.push('check_failed')
      return { kind: 'next', port: 'blocked', output: { ok: false, blocked: true, channel, reason: 'check_failed', reasons, error: errText(e) } }
    }
    if (reasons.length) return { kind: 'next', port: 'blocked', output: { ok: false, blocked: true, channel, reason: reasons[0], reasons } }
    return { kind: 'next', port: 'ok', output: { ok: true, blocked: false, channel, reason: null, reasons } }
  },
}
