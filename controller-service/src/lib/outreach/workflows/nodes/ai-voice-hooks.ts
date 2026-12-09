import type { NodeHooks } from '../library/contract'

// The hooks rows of the AI and voice nodes, spread by library/hooks.ts. Data only: ai-voice-library.ts loads attach.ts, which loads
// graph.ts and with it library/hooks.ts, so the rows must not live there.

export const AI_VOICE_HOOKS: Record<string, NodeHooks> = {
  phone_call: { agentFields: ['skillId'], agent: true, dryWait: { event: 'call.ended', matchKey: 'callId', minutes: 60 } },
  call_flow: { agentFields: ['skillId'], testAlone: false },
  ai_agent: { agentFields: ['skillId'], ai: true },
  agent_handover: { agentFields: ['skillId', 'agents'], agent: true, dryWait: { event: 'agent.finished', matchKey: 'jobId', minutes: 4320 } },
  llm_chain: { tool: ['getStoreInfo', 'searchProducts'], ai: true },
  text_classifier: { agentFields: ['agents'], ai: true },
  information_extractor: { ai: true },
  sentiment_analysis: { ai: true },
  summarize: { ai: true },
  guardrails: { ai: true },
  // Insert and Clear change what is remembered, so a dry run only says so (Get messages is read-only but shares the row).
  memory_manager: { sideEffect: true },
}
