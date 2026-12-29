import { useTranslations } from 'next-intl'
import { Badge, type Tone } from '@/components/admin/kit'
import { DRAFT_DAYS, type MailRow, type MailState } from '@controller/lib/outreach/mail/model'

const TONE: Record<MailState, Tone> = { draft: 'amber', queued: 'blue', sent: 'blue', replied: 'green', no_answer: 'muted', stopped: 'muted', failed: 'red' }

// i18n-keys: controller.console.outreach.mails.states.*, controller.console.outreach.mails.reasons.*
/** Why the mails of one business ended, in words. */
export function useReason() {
  const t = useTranslations('controller.console')
  return (mail: Partial<Pick<MailRow, 'reason'>>) => (mail.reason ? t(`outreach.mails.reasons.${mail.reason}`, { days: String(DRAFT_DAYS) }) : null)
}

/** Where the mails of one business stand, and why they ended. */
export function MailStatus({ mail, short }: { mail: Pick<MailRow, 'state'> & Partial<Pick<MailRow, 'reason' | 'test'>>; /** Without the reason. */ short?: boolean }) {
  const t = useTranslations('controller.console')
  const reason = useReason()
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone={TONE[mail.state]}>{t(`outreach.mails.states.${mail.state}`)}</Badge>
      {mail.test && <Badge>{t('outreach.mails.test')}</Badge>}
      {!short && mail.reason && <span className="text-xs text-foreground-muted">{reason(mail)}</span>}
    </span>
  )
}

const REFUSALS = ['off', 'not_live', 'not_draft', 'no_workflow', 'nobody', 'not_ready', 'test_addresses'] as const
export type Refusal = (typeof REFUSALS)[number]
/** The server's code as one the texts know. */
export const refusalOf = (code: unknown): Refusal | null => REFUSALS.find(r => r === code) ?? null
