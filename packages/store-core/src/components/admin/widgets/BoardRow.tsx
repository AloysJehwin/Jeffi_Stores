'use client'

import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { Boards } from './boards'

/** Which cards a section shows: its own, or one of its named boards. There only once someone made a board. */
export function BoardRow({ boards, onChoose }: { boards: Boards; onChoose: (id: string | null) => void }) {
  const t = useTranslations('admin.adjust.cardKit.boards')
  const options = [{ value: '', label: t('standard') }, ...boards.list.map((b) => ({ value: b.id, label: b.name }))]
  return (
    <nav data-adjust-ui="" aria-label={t('label')} className="col-span-full mb-3 basis-full overflow-x-auto print:hidden [.flex>&]:mb-0 [.grid>&]:mb-0 [.space-y-4>&]:mb-0">
      <SegmentedControl options={options} value={boards.active?.id ?? ''} onChange={(v) => onChoose(v || null)} ariaLabel={t('label')} />
    </nav>
  )
}
