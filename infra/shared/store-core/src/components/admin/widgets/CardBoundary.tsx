'use client'

import { Component, type ReactNode } from 'react'
import { cardProps, useCardSlot } from '@/components/admin/kit/card-slot'
import { FormButton } from '@/components/admin/kit/form'
import { useWidgetText } from './stores'

// Each card on its own: one that fails to draw says so in its place, with its name and the rest of the page kept.

interface Props {
  id: string
  /** The card's settings as text: a changed card is drawn again. */
  version: string
  title?: string
  children: ReactNode
}

export class CardBoundary extends Component<Props, { failed: boolean; version: string }> {
  state = { failed: false, version: this.props.version }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  static getDerivedStateFromProps(p: Props, s: { failed: boolean; version: string }) {
    return p.version === s.version ? null : { failed: false, version: p.version }
  }

  componentDidCatch(error: unknown) {
    console.error('[cards] a card failed', this.props.id, error)
  }

  render() {
    return this.state.failed ? <CardFailed title={this.props.title} onRetry={() => this.setState({ failed: false })} /> : this.props.children
  }
}

/** Still the card's place on the page, so its settings open as before. */
function CardFailed({ title, onRetry }: { title?: string; onRetry: () => void }) {
  const { t } = useWidgetText()
  return (
    <div {...cardProps(useCardSlot())} role="alert" data-part="card-failed" className="h-full min-w-0 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      {title && <p className="break-words text-sm font-semibold text-foreground">{title}</p>}
      <p className="mt-1 break-words text-xs text-foreground-muted">{t('cardFailed')}</p>
      <FormButton type="button" variant="secondary" onClick={onRetry} className="mt-2 rounded-lg px-3 text-xs">
        {t('retry')}
      </FormButton>
    </div>
  )
}
