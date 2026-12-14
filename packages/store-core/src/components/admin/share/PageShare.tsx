'use client'

import { usePathname } from 'next/navigation'
import type { RecordRef } from '@/lib/team-hub/types'
import ShareMenu from './ShareMenu'
import { useShareConfig } from './ShareProvider'

const HIDDEN = new Set(['new', 'add', 'edit', 'create', 'drafts', 'setup', 'scan', 'authorize', 'site-builder', 'login', 'plan-locked'])

type Props = { title?: string; record?: RecordRef }

/** The automatic Share button in PageHeader: list and view pages only. */
export default function PageShare(props: Props) {
  return useShareConfig() ? <Auto {...props} /> : null
}

function Auto({ title, record }: Props) {
  const path = usePathname() ?? ''
  if (path.startsWith('/pay/') || path.startsWith('/admin/pay/')) return null
  if (path.split('/').some(s => HIDDEN.has(s))) return null
  return <ShareMenu title={title} record={record} />
}
