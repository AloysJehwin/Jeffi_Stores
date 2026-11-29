import type { Metadata } from 'next'
import { appIcons } from '@/lib/shared/app-icons'

// The business portal's own tab icon (its layout below is a client component, which can't export metadata).
export const metadata: Metadata = { icons: appIcons('business') }

export default function BusinessGroupLayout({ children }: { children: React.ReactNode }) {
  return children
}
