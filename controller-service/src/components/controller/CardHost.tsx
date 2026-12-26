'use client'

import type { ReactNode } from 'react'
import { WidgetHostContext, type WidgetHost } from '@/components/admin/widgets/stores'

// Where the console's and the owner portal's adjustable cards keep each person's layouts. No catalog: a card keeps
// the page's own values; its name, look, size and place can change.
export const CARD_HOSTS: Record<'console' | 'portal', WidgetHost> = {
  console: { layouts: '/api/controller/widget-layouts', catalog: false },
  portal: { layouts: '/api/ecom/widget-layouts', catalog: false },
}

export default function CardHost({ app, children }: { app: keyof typeof CARD_HOSTS; children: ReactNode }) {
  return <WidgetHostContext.Provider value={CARD_HOSTS[app]}>{children}</WidgetHostContext.Provider>
}
