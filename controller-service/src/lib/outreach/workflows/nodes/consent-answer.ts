// Pure rules of contact.consent, shared with the editor's checks (no server imports here).

const YES = new Set(['true', 'yes', 'y', 'on', '1', 'agreed', 'opted_in'])

/** Reads the run's data (or the agent's own answer, $fromAI): a fixed "yes" typed into the node would opt everyone in. */
export const FROM_DATA = /\{\{[\s\S]*?(\$?(input|trigger|nodes|vars|json)\.|\$fromAI\()[\s\S]*?\}\}/

/** Only an explicit yes counts. */
export function saidYes(v: unknown): boolean {
  if (v === true || v === 1) return true
  return typeof v === 'string' && YES.has(v.trim().toLowerCase())
}
