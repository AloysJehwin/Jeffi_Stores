import type { PromptLocale } from '@/lib/ai/prompt-locale'
import type { AgentActor } from '@/lib/admin-agent/permissions'

// What runTurn needs from an assistant: its tools, who may use them, its prompt and where chats are kept.
// The store admin's assistant is the default kit (STORE_KIT in turn.ts); the controller brings its own.

export interface KitTool {
  name: string
  description: string
  inputSchema: { type: 'object'; properties: Record<string, any>; required?: string[] }
  mutating: boolean
  handler: (input: Record<string, unknown>, actor?: AgentActor) => Promise<unknown>
  /** Outside India: the tool's words for that store (its currency and zone), or null when only an Indian store has it. */
  abroad?: ((loc: PromptLocale, tool: KitTool) => Partial<Pick<KitTool, 'description' | 'inputSchema'>>) | null
}

export interface HistoryRow {
  role: string
  content: string
  tool_calls?: unknown
}

/** The assistant's finished answer, as stored with the conversation. */
export interface KitReply {
  content: string
  toolCalls: unknown[]
  uiBlocks: unknown[]
  proposedActions: unknown[]
  pickers: unknown[]
}

/** Claude's instructions in two parts: the same words for every store (they share its cache), and this store's. */
export interface ClaudePrompt {
  shared: string
  own: string
}

export interface AgentKit {
  id: string
  /** The AI billing feature key the turn's model calls are priced under. */
  aiFeature: string
  /** The store assistant's own flows: quotation shortcuts, store-data RAG, WhatsApp. */
  storeFlows: boolean
  tools: KitTool[]
  getTool(name: string): KitTool | null
  toolAllowed(name: string, actor: AgentActor): boolean
  /** Markdown for the system prompt: what this actor may see and do. A store abroad (`loc`) has no India-only areas. */
  describeCapabilities(actor: AgentActor, loc?: PromptLocale): string
  /** Tools every turn offers on the keyword-gated (Ollama) path. */
  coreTools: ReadonlySet<string>
  /** Extra tools offered when the message matches. */
  toolGroups: { test: RegExp; tools: string[] }[]
  /** System prompt on the Claude path (stable, cached across turns). */
  claudePrompt(): Promise<string | ClaudePrompt>
  /** The Claude path: tools described from the start (the others load by name), their area in that list, and
   *  instructions added to single tools. Without it every tool is described. */
  toolLoading?: { loaded: ReadonlySet<string>; areaOf(name: string): string; notes(loc: PromptLocale): Record<string, string> }
  /** System prompt on the keyword-gated path. */
  plainPrompt(userMessage: string): Promise<string>
  loadHistory(conversationId: string, limit: number): Promise<HistoryRow[]>
  saveReply(actor: AgentActor, conversationId: string, reply: KitReply): Promise<void>
}
