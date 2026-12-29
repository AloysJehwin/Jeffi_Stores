import Link from 'next/link'
import { GitBranch } from 'lucide-react'
import { useTranslations } from 'next-intl'
import ClosableNote from '@/components/ui/ClosableNote'
import type { GithubNoticeData } from '@controller/lib/team-access/github-notice'

const LINK = 'font-medium underline underline-offset-2'

export default function GithubNotice({ notice }: { notice: GithubNoticeData | null }) {
  const t = useTranslations('controller.console')
  if (!notice) return null
  // A later invitation shows again, whatever was closed before.
  const id = notice.kind === 'no_login' ? 'github-login' : `github-invite:${notice.links.map(l => l.label).join(',')}`
  return (
    <ClosableNote id={id} icon={<GitBranch />} className="mb-4">
      {notice.kind === 'no_login'
        ? t.rich('github.noLogin', { link: chunks => <Link href="/settings" className={LINK}>{chunks}</Link> })
        : t.rich('github.invite', {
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
    </ClosableNote>
  )
}
