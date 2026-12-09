import { agentHandover, aiAgentStep } from './ai-agent'
import { guardrails, informationExtractor, llmChain, sentimentAnalysis, summarize, textClassifier } from './ai-chains'
import { callFlow } from './call-flow'
import { phoneCall } from './phone-call'
import type { NodeExecutor } from './types'

// Executors of this family's new service nodes (WORKFLOW_N8N_NODES.md); nodes/index.ts spreads it. memory_manager is in nodes/memory.ts
// (MEMORY_EXECUTORS). Sub-nodes (chat_model, memory, structured_output, speech_to_text, text_to_speech, workflow_tool) never run as steps.
export const AI_VOICE_EXECUTORS: Record<string, NodeExecutor> = {
  phone_call: phoneCall,
  call_flow: callFlow,
  ai_agent: aiAgentStep,
  agent_handover: agentHandover,
  llm_chain: llmChain,
  text_classifier: textClassifier,
  information_extractor: informationExtractor,
  sentiment_analysis: sentimentAnalysis,
  summarize,
  guardrails,
}
