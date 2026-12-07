import Link from 'next/link'
import { GitBranch } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { GithubNoticeData } from '@controller/lib/team-access/github-notice'

const LINK = 'font-medium underline underline-offset-2'

export default function GithubNotice({ notice }: { notice: GithubNoticeData | null }) {
  const t = useTranslations('controller.console')
  if (!notice) return null
  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
      <GitBranch className="mt-0.5 h-4 w-4 shrink-0" />
      {notice.kind === 'no_login' ? (
        <p className="min-w-0 break-words">
          {t.rich('github.noLogin', { link: chunks => <Link href="/settings" className={LINK}>{chunks}</Link> })}
        </p>
      ) : (
        <p className="min-w-0 break-words">
          {t.rich('github.invite', {
            links: () => (
              <>
                {notice.links.map((l, i) => (
                  <span key={l.href}>
                    {i > 0 && ', '}
                    <a href={l.href} target="_blank" rel="noreferrer" className={LINK}>{l.label}</a>
                  </span>
                ))}
              </>
            ),
          })}
        </p>
      )}
    </div>
  )
}
