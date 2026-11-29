// Owner mail to the platform team: help@reply.<domain> starts a conversation, help+<token>@reply.<domain> (the
// Reply-To on our answers) continues one. Same receiving domain as the customer reply+ addresses.

export const helpMailDomain = () => process.env.REPLY_MAIL_DOMAIN || `reply.${process.env.PLATFORM_DOMAIN || 'jeffistores.in'}`

export function ownerHelpAddress(token?: string | null, domain = helpMailDomain()): string {
  return token ? `help+${token}@${domain}` : `help@${domain}`
}

/** null when the address isn't ours; token null for the plain help@ address. */
export function parseOwnerHelpAddress(addr: string, domain = helpMailDomain()): { token: string | null } | null {
  const m = /^help(?:\+([a-z0-9]{16,32}))?@(.+)$/i.exec(addr.trim().replace(/^.*<|>.*$/g, ''))
  if (!m || m[2].toLowerCase() !== domain.toLowerCase()) return null
  return { token: m[1]?.toLowerCase() ?? null }
}
