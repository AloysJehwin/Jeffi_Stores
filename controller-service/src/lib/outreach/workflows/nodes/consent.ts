import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import { normalizePhone } from '../../phone'
import { recipientRefusal, upsertRecipient } from '../recipient'
import { nodeTestRecipient } from '../test-numbers'
import type { NodeResult } from '../types'
import { FROM_DATA, saidYes } from './consent-answer'
import { actorOf, errText } from './shared'
import type { NodeContext, NodeExecutor } from './types'

// contact.consent: saves a WhatsApp opt-in the person gave elsewhere (a ticked box on a form) with its evidence, as the
// voice agent's recordConsent does for a spoken yes. Only an explicit yes read from the run's data counts; it never
// lifts an opt-out or suppression, never overwrites an earlier opt-in, and a dry run records nothing.

const text = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').trim().slice(0, max)
const port = (p: 'yes' | 'no' | 'blocked', output: Record<string, unknown>): NodeResult => ({ kind: 'next', port: p, output })
const blocked = (reason: string) => port('blocked', { consented: false, recorded: false, reason })
const isOut = (c: { opted_out_at?: string | null; status?: string | null }) => !!c.opted_out_at || c.status === 'opted_out' || c.status === 'suppressed'

export const contactConsent: NodeExecutor = {
  async execute(ctx: NodeContext) {
    try {
      return await record(ctx)
    } catch (e) {
      // Nothing is saved when a step fails; the run fails with the reason rather than carrying on as a yes.
      return { kind: 'fail', error: `consent_failed: ${errText(e)}` }
    }
  },
}

async function record(ctx: NodeContext): Promise<NodeResult> {
  const raw = (ctx.node.config as Record<string, unknown> | undefined)?.consent
  if (typeof raw !== 'string' || !FROM_DATA.test(raw)) return { kind: 'fail', error: 'consent_not_from_data' }
  const source = text(ctx.config.source, 120)
  const wording = text(ctx.config.wording, 500)
  if (!source) return { kind: 'fail', error: 'source_required' }
  if (!wording) return { kind: 'fail', error: 'wording_required' }

  const given = text(ctx.config.to, 40)
  const phone = given ? normalizePhone(given) : ctx.contact.phone || null
  if (given && !phone) return { kind: 'fail', error: 'invalid_phone' }
  if (!phone) return { kind: 'fail', error: 'no_contact' }

  if (!saidYes(ctx.config.consent)) return port('no', { consented: false, recorded: false, reason: 'not_given' })
  const testNumber = await nodeTestRecipient(ctx, phone)
  if (!testNumber && (await recipientRefusal(phone))) return blocked('opted_out')

  const evidence = {
    at: ctx.now.toISOString(),
    via: 'workflow',
    workflowId: ctx.workflow.id,
    runId: ctx.run.id,
    nodeId: ctx.node.id,
    source,
    wording,
    proof: text(ctx.config.proof, 200) || null,
    answer: text(ctx.config.consent, 40),
    answerFrom: raw.slice(0, 200),
  }
  if (ctx.dry ?? ctx.run.is_dry) return port('yes', { consented: true, recorded: false, dry: true, wouldRecord: { source, wording, proof: evidence.proof } })

  let contact = ctx.contact
  if (phone !== ctx.contact.phone) {
    if (ctx.run.is_test && !testNumber) return { kind: 'fail', error: `not_test_number: ${phone} is not a test number (the workflow's Settings › Test numbers); run it dry or add it there` }
    contact = await upsertRecipient(phone, { overwrite: !!ctx.run.is_test })
  }
  // A store's customer opts in with the store, not the platform.
  if (contact.kind === 'shopper' || contact.program === 'store') return blocked('store_customer')
  if (!testNumber && isOut(contact)) return blocked('opted_out')
  if (contact.consent_whatsapp_at) return port('yes', { consented: true, recorded: false, already: true, at: contact.consent_whatsapp_at })

  const r = await outreachPool().query(
    `UPDATE outreach_contacts SET consent_whatsapp_at = $2, consent_evidence = $3, updated_at = now()
      WHERE id = $1 AND consent_whatsapp_at IS NULL AND opted_out_at IS NULL AND status IS DISTINCT FROM 'opted_out' AND status IS DISTINCT FROM 'suppressed'
      RETURNING consent_whatsapp_at`,
    [contact.id, ctx.now, JSON.stringify(evidence)]
  )
  if (!r.rows[0]) {
    // Changed since it was read: an opt-in from elsewhere stands, an opt-out wins.
    const now = (await outreachPool().query(`SELECT consent_whatsapp_at, opted_out_at, status FROM outreach_contacts WHERE id = $1`, [contact.id])).rows[0]
    if (!now || isOut(now)) return blocked('opted_out')
    return port('yes', { consented: true, recorded: false, already: true, at: now.consent_whatsapp_at })
  }
  await recordEvent(contact.id, 'consent_recorded', { actor: actorOf(ctx), data: evidence })
  return port('yes', { consented: true, recorded: true, at: ctx.now.toISOString() })
}
