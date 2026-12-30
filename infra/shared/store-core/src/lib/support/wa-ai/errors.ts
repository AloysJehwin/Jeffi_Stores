// A readable reason for an AI failure, shown on the insight card.
export function aiErrorMessage(err: unknown): string {
  const e = err as { name?: string; message?: string } | null
  if (e?.name === 'AiWalletError') return 'AI credits are used up. Top up the AI wallet to read messages.'
  if (e?.name === 'AiClientError') return 'The AI service is unavailable right now. Try again in a moment.'
  const m = typeof e?.message === 'string' ? e.message.trim() : ''
  return m ? m.slice(0, 300) : 'The AI could not read this message.'
}

export const NO_AI_PLAN_MESSAGE = "AI isn't included in this plan."
