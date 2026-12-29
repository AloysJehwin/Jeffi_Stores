'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { Boards } from './boards'

/** Which cards a section shows: its own, or one of its named boards. There only once someone made a board. A phone
 * chooses from a list, which holds any number of boards and long names; a wider screen shows them side by side. */
export function BoardRow({ boards, onChoose }: { boards: Boards; onChoose: (id: string | null) => void }) {
  const t = useTranslations('admin.adjust.cardKit.boards')
  const phone = useIsMobile()
  const options = [{ value: '', label: t('standard') }, ...boards.list.map((b) => ({ value: b.id, label: b.name }))]
  const value = boards.active?.id ?? ''
  const choose = (v: string) => onChoose(v || null)
  return (
    <nav data-adjust-ui="" aria-label={t('label')} className="col-span-full mb-3 basis-full overflow-x-auto print:hidden max-md:overflow-visible [.flex>&]:mb-0 [.grid>&]:mb-0 [.space-y-4>&]:mb-0">
      {phone ? <AdminSelect ariaLabel={t('label')} value={value} options={options} onChange={choose} /> : <SegmentedControl options={options} value={value} onChange={choose} ariaLabel={t('label')} />}
    </nav>
  )
}
