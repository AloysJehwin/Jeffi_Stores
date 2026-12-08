import { AsyncLocalStorage } from 'node:async_hooks'
import { currentRunLog } from './workflows/run-log'

// Why a WhatsApp template was refused, in plain words: the run log says it, and the node that asked gets it even through
// the agent tools, which answer only "failed".

const WHY: Record<string, string> = {
  template_not_approved: 'it is not approved on the sending WhatsApp number yet',
  not_utility: 'it is not a utility template, and workflows send utility templates only',
}

const asked = new AsyncLocalStorage<{ why?: string }>()

/** Notes messaging-service's refusal code for a template; the sentence, or null for any other code. */
export function noteRefusal(slug: string, code: string | null | undefined): string | null {
  if (!code || !Object.hasOwn(WHY, code)) return null
  const why = `WhatsApp template ${slug} was not sent: ${WHY[code]}`
  const note = asked.getStore()
  if (note) note.why = why
  currentRunLog()?.add({ level: 'warn', kind: 'tool', message: why, data: { template: slug, code } })
  return why
}

/** `send`'s outcome with the refusal sentence as its error, when a template inside it was refused. */
export async function withRefusal<T extends { ok: boolean; error?: string }>(send: () => Promise<T>): Promise<T> {
  const note: { why?: string } = {}
  const out = await asked.run(note, send)
  return !out.ok && note.why ? { ...out, error: note.why } : out
}
