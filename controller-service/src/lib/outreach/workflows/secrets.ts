// Workflow secrets are platform secrets: {{secrets.NAME}} reads WORKFLOW_SECRET_<NAME>. Nothing is typed in or stored here.

export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/
export const SECRET_PREFIX = 'WORKFLOW_SECRET_'

/** Plain values by name; a name that is not set is simply absent. */
export function resolveSecrets(names: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of names) {
    const value = SECRET_NAME.test(name) ? process.env[`${SECRET_PREFIX}${name}`] : undefined
    if (value) out[name] = value
  }
  return out
}

/** The names that are set, never a value. */
export function listSecretNames(): string[] {
  const names = Object.keys(process.env).filter(k => k.startsWith(SECRET_PREFIX)).map(k => k.slice(SECRET_PREFIX.length))
  return Object.keys(resolveSecrets(names)).sort()
}

/** Set or missing for each name; the value is not read into the result. */
export function secretStatus(names: string[]): { name: string; set: boolean }[] {
  const set = resolveSecrets(names)
  return names.map(name => ({ name, set: typeof set[name] === 'string' }))
}
