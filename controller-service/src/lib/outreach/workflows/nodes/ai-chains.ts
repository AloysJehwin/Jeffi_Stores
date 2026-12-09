import { agentRouter } from './agents'
import { aiExtract, aiGenerate, aiSentiment, aiSummarize, aiTranslate } from './ai'
import { aiAnswer, aiDecide, aiModerate, aiScore } from './ai-extra'
import { aiClassify } from './classify'
import type { NodeExecutor } from './types'

// Basic LLM Chain, Text Classifier, Information Extractor, Sentiment Analysis, Summarize and Guardrails (WORKFLOW_N8N_NODES.md §4):
// each is a service node whose operation picks one of the old AI executors. The prompts, exits and outputs are theirs, so an
// upgraded node behaves as the one it replaces.

/** A node whose `operation` picks the executor; the first operation is the default, an unknown one fails. */
function byOperation(table: Record<string, NodeExecutor>): NodeExecutor {
  const first = Object.keys(table)[0]
  return {
    async execute(ctx) {
      const op = typeof ctx.config.operation === 'string' && ctx.config.operation ? ctx.config.operation : first
      const ex = table[op]
      return ex ? ex.execute(ctx) : { kind: 'fail', error: `Unknown operation: ${op.slice(0, 40)}` }
    },
  }
}

export const llmChain = byOperation({ write: aiGenerate, translate: aiTranslate, answer: aiAnswer })
export const textClassifier = byOperation({ classify: aiClassify, decide: aiDecide, route: agentRouter })
export const informationExtractor = byOperation({ extract: aiExtract, score: aiScore })
export const sentimentAnalysis = aiSentiment
export const summarize = aiSummarize

/** Guardrails passes what Moderate called safe and stops the rest; the verdict (safe, abusive or spam) stays in the output. */
export const guardrails: NodeExecutor = {
  async execute(ctx) {
    const r = await aiModerate.execute(ctx)
    return r.kind === 'next' ? { ...r, port: r.port === 'safe' ? 'pass' : 'fail' } : r
  },
}
