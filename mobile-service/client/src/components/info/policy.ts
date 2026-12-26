import { Linking } from 'react-native'
import { Archive, BadgeCheck, CircleHelp, CircleX, FileText, Phone, ShieldCheck } from 'lucide-react-native'
import { Undo2 } from '../../ui/dir-icons'
import type { IconComponent } from '../../ui'
import { absUrl } from '../../lib/links'
import { currentLocale } from '../../i18n'

// The /legal page's per-policy icons and the PDF download.

export const POLICY_ICONS: Record<string, IconComponent> = {
  'privacy-policy': ShieldCheck,
  'terms-and-conditions': FileText,
  'return-refund-policy': Undo2,
  'shipping-policy': Archive,
  'cancellation-policy': CircleX,
  'warranty-policy': BadgeCheck,
  faq: CircleHelp,
  'grievance-redressal': Phone,
}
export const DEFAULT_POLICY_ICON: IconComponent = FileText

// The browser it opens in has no language cookie, so the PDF is asked for in the app's language.
export const openPolicyPdf = (slug: string) => {
  const url = absUrl(`/api/legal/${slug}/pdf?locale=${encodeURIComponent(currentLocale())}`)
  if (url) Linking.openURL(url)
}
