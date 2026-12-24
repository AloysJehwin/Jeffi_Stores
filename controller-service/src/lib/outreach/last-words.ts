import type { TranscriptTurn } from './turns'
import type { OutputField } from './workflows/node-manifest/attach'

// "Don't call me again", and they hang up: the agent had no time to record it. So once a call is over, the words it never
// answered are read for that one request (call-events.ts then opts them out, as its tool would have).

const STOP: OutputField = {
  name: 'stop',
  type: 'boolean',
  description:
    'true only when the caller clearly asks never to be called or contacted again, or to be taken off the list. false for anything else, such as busy, call later, not interested, wrong number, who is this or goodbye',
  values: [],
}

/** The end of the call from the agent's last line on when nobody answered what they said after it; a call it only got to greet them on, whole. */
export function unanswered(all: TranscriptTurn[]): TranscriptTurn[] {
  const turns = all.filter(t => !t.fixed)
  const spoken = turns.filter(t => t.role === 'agent').length
  const end = spoken > 1 ? turns.slice(turns.map(t => t.role).lastIndexOf('agent')) : turns
  return end.some(t => t.role === 'caller') ? end : []
}

/** Whether they asked for that in words the agent never answered; false when the model can't be reached. */
export async function hungUpOnStop(turns: TranscriptTurn[]): Promise<boolean> {
  const end = unanswered(turns)
  if (!end.length) return false
  const { extractFields } = await import('./workflows/nodes/structured')
  const said = await extractFields([STOP], '', end.map(t => `${t.role === 'agent' ? 'Agent' : 'Caller'}: ${t.text}`).join('\n'))
  return said.stop === true
}
