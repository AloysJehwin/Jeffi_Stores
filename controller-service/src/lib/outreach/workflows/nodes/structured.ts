import type { OutputField } from '../node-manifest/attach'
import { outcomeValues, structuredOf, type OutputSpec } from '../attach'
import { askStructured, asData, DATA_RULE, type JsonSchema } from './ai-util'

// Structured Output (WORKFLOW_N8N_NODES.md §3): the fields a conversation must return. Under an AI Agent it is read here and by
// compileCallAgent (attach.ts); a field called `outcome` with allowed values is what the call records as its outcome.

export { outcomeValues, structuredOf, type OutputSpec }

/** The JSON schema of some output fields; every field is optional, so one the conversation never settled is simply left out. */
export function outputSchema(fields: OutputField[]): JsonSchema {
  const properties: Record<string, JsonSchema> = {}
  for (const f of fields) {
    const description = [f.description, f.type === 'date' ? 'an ISO 8601 date or time' : ''].filter(Boolean).join(', ')
    properties[f.name] = { type: f.type === 'date' ? 'string' : f.type, ...(description ? { description } : {}), ...(f.values.length ? { enum: f.values } : {}) }
  }
  return { type: 'object', properties, additionalProperties: false }
}

/** Reads the given fields out of a conversation through the gateway; a field it never settled is left out, and a gateway miss gives {}. */
export async function extractFields(fields: OutputField[], instruction: string, source: string, summary: string | null = null, what = 'phone call'): Promise<Record<string, unknown>> {
  if (!fields.length || !source.trim()) return {}
  try {
    const r = await askStructured({
      system: `Read the ${what} and fill in the fields below from what was said. Leave a field out when it did not settle it; never guess.${instruction ? `\nRules: ${instruction}` : ''}\n${DATA_RULE}`,
      user: `${asData(source.slice(-6000), 'transcript')}${summary ? `\nSummary:\n${asData(summary.slice(0, 800), 'summary')}` : ''}`,
      maxTokens: 400,
      schema: outputSchema(fields),
      noCache: true, // the gateway's cache takes near matches, and one word turns what was said
    })
    if (!r.ok || !r.value || typeof r.value !== 'object' || Array.isArray(r.value)) return {}
    const v = r.value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const f of fields) if (v[f.name] !== undefined && v[f.name] !== null && v[f.name] !== '') out[f.name] = v[f.name]
    return out
  } catch {
    return {}
  }
}

/**
 * What a finished call's `output` holds: the outcome and call-back time the call recorded, and every other field of the
 * Structured Output read out of the transcript (a field the conversation never settled is left out).
 */
export async function callOutput(
  spec: OutputSpec | null,
  known: { outcome: string | null; callbackAt: string | null },
  transcriptText: string,
  summary: string | null
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  if (known.outcome) out.outcome = known.outcome
  if (known.callbackAt) out.callbackAt = known.callbackAt
  const rest = (spec?.fields ?? []).filter(f => f.name !== 'outcome' && !(f.name === 'callbackAt' && known.callbackAt))
  return { ...(await extractFields(rest, spec?.instruction ?? '', transcriptText, summary)), ...out }
}
