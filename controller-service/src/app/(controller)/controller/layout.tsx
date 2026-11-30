import type { Metadata } from 'next'
import ControllerLayout, { metadata as base } from '@controller/components/controller/ControllerLayout'
import { appIcons } from '@/lib/shared/app-icons'

export const metadata: Metadata = { ...(base as Metadata), icons: appIcons('controller') }
export const dynamic = 'force-dynamic'
export default ControllerLayout
