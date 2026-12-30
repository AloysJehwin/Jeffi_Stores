// Which WhatsApp provider's approval counts for a template: each carries its own ref and status.

/** The WhatsApp provider that sends for this store right now (Twilio when it can't be told). */
export async function activeWhatsAppProvider(): Promise<'twilio' | 'aws' | 'meta'> {
  try {
    const { getWhatsAppProvider } = await import('@/lib/shared/messaging')
    const name = (await getWhatsAppProvider()).name
    return name === 'aws' || name === 'meta' ? name : 'twilio'
  } catch {
    return 'twilio'
  }
}

/** Approved on that provider: its own ref and its own approval status, whatever the other provider says. */
export function approvedOnProvider(t: { provider_ref?: string | null; approval_status?: string | null; aws_ref?: string | null; aws_approval_status?: string | null; meta_status?: string | null } | null | undefined, provider: 'twilio' | 'aws' | 'meta'): boolean {
  if (!t) return false
  // A Meta number's templates live on its own WABA (wa_meta_templates), so only a row that carries that status counts.
  if (provider === 'meta') return t.meta_status === 'approved'
  return provider === 'aws' ? t.aws_approval_status === 'approved' && !!t.aws_ref : t.approval_status === 'approved' && !!t.provider_ref
}
