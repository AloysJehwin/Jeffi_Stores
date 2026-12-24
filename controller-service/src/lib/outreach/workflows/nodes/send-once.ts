import { outreachPool } from '../../db'
import type { NodeResult } from '../types'
import { stepKey, type NodeContext } from './types'

// A node's step is saved only after it ran, so a crash between "message sent" and "step saved" re-runs the node. A send
// must not go out twice: before sending, the node leaves a marker on the run row (outside the engine's in-memory
// context, which only overwrites it once the step is saved); a replay that finds the marker does not send blindly.

export interface OnceOptions {
  /** 'whatsapp' sends leave an outreach_messages row, so a replay can tell whether the first attempt got out. */
  channel: 'whatsapp' | 'other'
  /** What the node returns when the first attempt is confirmed to have gone out. */
  replayed: NodeResult
  /** What it returns when it cannot tell (default: the error exit). Nothing is sent in that case. */
  unconfirmed?: NodeResult
}

const keyOf = (ctx: NodeContext) => `${ctx.node.id}:${stepKey(ctx)}`

export async function sendOnce(ctx: NodeContext, opts: OnceOptions, send: () => Promise<NodeResult>): Promise<NodeResult> {
  // A live call's tool is never replayed (nobody retries it), and the run's step stands still meanwhile: asked again, it sends again.
  if (ctx.liveCall) return send()
  const key = keyOf(ctx)
  const marks = (ctx.run.context as unknown as { _sends?: Record<string, { at?: string }> })?._sends
  const prior = marks && typeof marks === 'object' ? marks[key] : undefined
  const unconfirmed: NodeResult = opts.unconfirmed ?? { kind: 'next', port: 'error', output: { ok: false, error: 'send_unconfirmed' } }
  if (prior) {
    if (opts.channel === 'whatsapp' && prior.at) {
      let went = false
      try {
        const r = await outreachPool().query(`SELECT 1 FROM outreach_messages WHERE contact_id = $1 AND direction = 'out' AND status IS DISTINCT FROM 'failed' AND created_at >= $2::timestamptz LIMIT 1`, [ctx.contact.id, prior.at])
        went = (r.rows ?? []).length > 0
      } catch {
        return unconfirmed
      }
      if (went) return opts.replayed
    } else {
      return unconfirmed
    }
  }
  try {
    await outreachPool().query(
      `UPDATE workflow_runs SET context = jsonb_set(context, '{_sends}', COALESCE(context->'_sends', '{}'::jsonb) || jsonb_build_object($2::text, jsonb_build_object('at', now()))) WHERE id = $1`,
      [ctx.run.id, key]
    )
  } catch {
    /* the marker is a safeguard; a failed write must not stop the message */
  }
  return send()
}
