'use client'

import type { ReactNode } from 'react'
import { OpsApiProvider, WHATSAPP_API } from '@/components/admin/support/ops-api'

/** Points the ops components (TemplatePicker…) at the WhatsApp page's API. */
export default function OpsApiScope({ children }: { children: ReactNode }) {
  return <OpsApiProvider value={WHATSAPP_API}>{children}</OpsApiProvider>
}
