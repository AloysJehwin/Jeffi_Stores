'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, PageBody, PageHeader } from '@/components/admin/kit'
import { useAp } from '@/contexts/AdminHostContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { EnquirySourceStatus } from '@/lib/enquiries/connection'
import type { EnquirySwitches } from '@/lib/enquiries/notify'
import { ENQUIRIES_PATH, type EnquirySource } from '@/lib/enquiries/sources'
import NotifyCard from './_components/NotifyCard'
import SourceCard from './_components/SourceCard'

const API = '/api/admin/enquiries/sources'

/** The sites enquiries come from: each with the store's own access, and who hears of a new enquiry. */
export default function SourcesClient({ initial, switches, focus }: { initial: EnquirySourceStatus[]; switches: EnquirySwitches; focus: EnquirySource | null }) {
  const t = useTranslations('admin.customers')
  const ap = useAp()
  const canWrite = useCanWrite('enquiries')
  const [sources, setSources] = useState(initial)
  const [notify, setNotify] = useState(switches)

  useLiveRefresh(() => {
    void api<{ sources?: EnquirySourceStatus[]; notify?: EnquirySwitches }>(API)
      .then(({ ok, data }) => {
        if (!ok || !data.sources) return
        setSources(data.sources)
        if (data.notify) setNotify(data.notify)
      })
      .catch(() => {})
  })

  useEffect(() => {
    if (focus) document.getElementById(`source-${focus}`)?.scrollIntoView?.({ block: 'start' })
  }, [focus])

  return (
    <PageBody>
      <PageHeader back={{ href: ap(ENQUIRIES_PATH), label: t('enquiries.title') }} title={t('enquiries.setup.title')} description={t('enquiries.setup.description')} />
      {sources.map(s => (
        <SourceCard key={s.id} s={s} canWrite={canWrite} onChange={next => setSources(list => list.map(x => (x.id === next.id ? next : x)))} />
      ))}
      <NotifyCard value={notify} canWrite={canWrite} onChange={setNotify} />
    </PageBody>
  )
}
