// Why a node is held, in plain words, for the run log. The run page says the same in the viewer's language (runPage.why.*).
const TEXT: Record<string, string | ((detail: string) => string)> = {
  phone_busy: 'the number is busy with another AI conversation, agent job or call',
  outside_window: 'it is outside the calling window (Executions › Settings); only test numbers are called outside it',
  program_disabled: "live outreach is off and this number is not one of the program's test numbers",
  daily_cap: "today's call limit for the program is used up",
  concurrency: 'the program is already on as many calls at once as it allows',
  call_in_progress: 'this contact is already on a call',
  contact_in_agent_run: 'this contact is already in another AI conversation',
  voice_not_configured: 'the voice service is not set up on the controller (VOICE_SERVICE_URL)',
  dial_failed: 'the phone provider refused the call',
  taken_over: 'a team member has taken this lead over in Support › Team WhatsApp; steps that reach them wait until it is handed back',
  provider_not_configured: d => `the voice service is missing settings${d ? ` (${d})` : ''}; set them in Settings › Providers`,
}

/** `code` or `code: detail` (provider_not_configured: exotel.appId, exotel.callerId). */
export const holdText = (reason: string): string => {
  const i = reason.indexOf(':')
  const t = TEXT[i < 0 ? reason : reason.slice(0, i).trim()]
  if (!t) return reason
  return typeof t === 'function' ? t(i < 0 ? '' : reason.slice(i + 1).trim()) : t
}

const HOLDER: Record<string, string> = { agent_run: 'an AI conversation', job: 'an agent job', call: 'a call' }
const str = (v: unknown) => (typeof v === 'string' && v ? v : '')

/** "Held: <why> (by an AI conversation showcase-offer@v2, open since …). Tries again at …" */
export function heldMessage(reason: string | undefined, until: string, heldBy?: Record<string, unknown> | null): string {
  const kind = str(heldBy?.kind)
  const since = str(heldBy?.since)
  const by = heldBy ? ` (by ${HOLDER[kind] ?? kind} ${str(heldBy.what) || str(heldBy.id).slice(0, 8)}${since ? `, open since ${since}` : ''})` : ''
  return `Held: ${holdText(reason || 'held')}${by}. Tries again at ${until}`
}
