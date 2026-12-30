'use client'

import { usePathname } from 'next/navigation'
import type { RecordRef } from '@/lib/team-hub/types'
import ShareMenu from './ShareMenu'
import { useShareConfig } from './ShareProvider'
import { autoSharePath } from './page-link'

type Props = { title?: string; record?: RecordRef }

/** The automatic Share button in PageHeader: list and view pages only. */
export default function PageShare(props: Props) {
  return useShareConfig() ? <Auto {...props} /> : null
}

function Auto({ title, record }: Props) {
  return autoSharePath(usePathname() ?? '') ? <ShareMenu title={title} record={record} /> : null
}
