// Which WhatsApp provider's approval counts for a template: each carries its own ref and status.

/** The WhatsApp provider that sends for this store right now (Twilio when it can't be told). */
export async function activeWhatsAppProvider(): Promise<'twilio' | 'aws'> {
  try {
    const { getWhatsAppProvider } = await import('@/lib/shared/messaging')
    return (await getWhatsAppProvider()).name === 'aws' ? 'aws' : 'twilio'
  } catch {
    return 'twilio'
  }
}

/** Approved on that provider: its own ref and its own approval status, whatever the other provider says. */
export function approvedOnProvider(t: { provider_ref?: string | null; approval_status?: string | null; aws_ref?: string | null; aws_approval_status?: string | null } | null | undefined, provider: 'twilio' | 'aws'): boolean {
  if (!t) return false
  return provider === 'aws' ? t.aws_approval_status === 'approved' && !!t.aws_ref : t.approval_status === 'approved' && !!t.provider_ref
}
