import type { AiChatRequest } from '../../../sdk/types'

/** The request for a provider without Claude's tool loading and cache marks: the loaded tools, plain messages. */
export function plainChat(req: AiChatRequest): AiChatRequest {
  return {
    ...req,
    messages: req.messages.map(({ stableChars: _c, toolReferences: _r, ...m }) => m),
    ...(req.tools ? { tools: req.tools.filter(t => !t.deferred) } : {}),
  }
}
