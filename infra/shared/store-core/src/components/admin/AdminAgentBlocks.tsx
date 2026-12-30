'use client'

import { useMemo } from 'react'
import type { SurfaceIntent } from '@/lib/admin-agent/a2ui/actions'
import { toDisplayBlocks } from '@/lib/admin-agent/a2ui/from-blocks'
import { isA2uiBlock, type A2uiBlock } from '@/lib/admin-agent/a2ui/protocol'
import Surface from './agent/a2ui/Surface'
import QuotationResolver, { type QuotationResolverBlock } from './agent/QuotationResolver'

// A turn's blocks: A2UI surfaces, the quotation resolver, and blocks stored before A2UI (converted
// to surfaces here, with the model's narrower action list).

export interface BaseBlock {
  type: string
  [key: string]: unknown
}

export type UiBlock = BaseBlock | A2uiBlock | QuotationResolverBlock

interface Handlers {
  /** Return false when the answer cannot be taken yet, so the question stays open. */
  onPickOption?: (kind: string, option: { id: string; label: string }) => boolean | void
  onSendMessage?: (msg: string) => boolean | void
  pickerResolved?: boolean
}

export default function AdminAgentBlocks({ blocks, ...handlers }: Handlers & { blocks: UiBlock[] }) {
  return (
    <div className="space-y-3">
      {blocks.map((block, i) => (
        <Block key={isA2uiBlock(block) ? block.surfaceId : i} block={block} index={i} {...handlers} />
      ))}
    </div>
  )
}

function Block({ block, index, onPickOption, onSendMessage, pickerResolved }: Handlers & { block: UiBlock; index: number }) {
  // An answered picker from an older chat goes away; surfaces stay and lock.
  const hidden = !!pickerResolved && block.type === 'choice_picker'
  const shown = useMemo(() => (hidden ? [] : toDisplayBlocks([block], 'model', `stored_${index}`)), [block, index, hidden])

  const onIntent = (intent: SurfaceIntent) => {
    if (intent.type === 'send' && onSendMessage) return onSendMessage(intent.text)
    if (intent.type === 'pick' && onPickOption) return onPickOption(intent.kind, { id: intent.id, label: intent.label })
    return false
  }

  return (
    <>
      {shown.map(b =>
        isA2uiBlock(b) ? (
          <Surface key={b.surfaceId} messages={b.messages} onIntent={onIntent} locked={pickerResolved} />
        ) : (
          <QuotationResolver key="resolver" block={b} onSendMessage={onSendMessage} />
        )
      )}
    </>
  )
}
