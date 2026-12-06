import { useTranslations } from 'use-intl'
import ProfileCard from '../../src/components/account/ProfileCard'
import { useRequireAuth } from '../../src/components/account/hooks'
import { Screen } from '../../src/ui'

// The Profile section of controller-service app/(storefront)/account/page.tsx, opened for editing.

export default function ProfileScreen() {
  const tr = useTranslations('mobile.profile')
  useRequireAuth()

  return (
    <Screen title={tr('title')} mode="keyboard">
      <ProfileCard initialEditing />
    </Screen>
  )
}
