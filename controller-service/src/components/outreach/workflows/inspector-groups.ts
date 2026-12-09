import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'

/** How a node's fields are sectioned in the Inspector: a section id (its heading is `inspector.group.<id>`) and the field keys in it. */
export const FIELD_GROUPS: Record<string, readonly { id: string; keys: readonly string[] }[]> = {
  'call.place': [
    { id: 'number', keys: ['to'] },
    { id: 'exits', keys: ['exits', 'outcomes'] },
    { id: 'timing', keys: ['timeoutMinutes', 'callbackWorkflowId'] },
  ],
  'call.answer': [
    { id: 'incoming', keys: ['callId'] },
    { id: 'exits', keys: ['exits', 'outcomes'] },
    { id: 'timing', keys: ['timeoutMinutes'] },
  ],
  'agent.voice': [
    { id: 'agent', keys: ['skillId', 'instruction', 'greeting', 'language'] },
    { id: 'knows', keys: ['context', 'inputs'] },
    { id: 'model', keys: ['model', 'effort', 'maxTokens', 'maxToolCallsPerTurn'] },
    { id: 'memory', keys: ['memory', 'memoryKey'] },
  ],
  'voice.stt': [
    { id: 'engine', keys: ['provider', 'model', 'mode'] },
    { id: 'language', keys: ['language'] },
  ],
  'voice.tts': [
    { id: 'voice', keys: ['provider', 'voice', 'language'] },
    { id: 'tuning', keys: ['model', 'speed'] },
  ],
}

/**
 * The shown fields in their sections; a field no section lists goes last, in "more". A node with no sections is one unnamed section.
 * The fields only a tool has (its name and what the model is told) are their own "tool" section, last.
 */
export function groupFields<T extends Pick<FieldSpec, 'key' | 'toolOnly'>>(type: string, fields: readonly T[]): { id: string; fields: T[] }[] {
  const tool = fields.filter(f => f.toolOnly)
  const own = fields.filter(f => !f.toolOnly)
  const spec = FIELD_GROUPS[type]
  const sections = spec ? placed(spec, own) : [{ id: '', fields: [...own] }]
  return [...sections, { id: 'tool', fields: tool }].filter(g => g.fields.length)
}

function placed<T extends Pick<FieldSpec, 'key'>>(spec: readonly { id: string; keys: readonly string[] }[], fields: readonly T[]): { id: string; fields: T[] }[] {
  const listed = new Set(spec.flatMap(g => g.keys))
  const out = spec.map(g => ({ id: g.id, fields: g.keys.map(k => fields.find(f => f.key === k)).filter((f): f is T => !!f) }))
  const rest = fields.filter(f => !listed.has(f.key))
  if (rest.length) out.push({ id: 'more', fields: rest })
  return out
}
