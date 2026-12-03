import Link from 'next/link'
import { GitBranch } from 'lucide-react'
import type { GithubNoticeData } from '@controller/lib/team-access/github-notice'

const LINK = 'font-medium underline underline-offset-2'

export default function GithubNotice({ notice }: { notice: GithubNoticeData | null }) {
  if (!notice) return null
  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
      <GitBranch className="mt-0.5 h-4 w-4 shrink-0" />
      {notice.kind === 'no_login' ? (
        <p>
          You have no repository access yet: your GitHub username is missing. <Link href="/settings" className={LINK}>Add it in Settings</Link>.
        </p>
      ) : (
        <p>
          Accept your GitHub invitation to get repository access:{' '}
          {notice.links.map((l, i) => (
            <span key={l.href}>
              {i > 0 && ', '}
              <a href={l.href} target="_blank" rel="noreferrer" className={LINK}>{l.label}</a>
            </span>
          ))}
          .
        </p>
      )}
    </div>
  )
}
