import { useRouter } from 'expo-router'
import { MessageSquare } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { EmptyState, Screen, ScreenHeader, Spinner } from '../../src/ui'
import SupportChat from '../../src/components/info/SupportChat'
import { useAuthStore } from '../../src/stores/authStore'
import { openHref } from '../../src/lib/links'

// The support chat, full screen (web: the chat on /support).
export default function SupportChatScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.support')
  const { user, isLoading } = useAuthStore()
  if (user) return <SupportChat />
  return (
    <Screen header={<ScreenHeader title={tr('chat.title')} />} mode="none">
      {isLoading ? (
        <Spinner />
      ) : (
        <EmptyState
          fill
          icon={MessageSquare}
          title={tr('chat.signInTitle')}
          message={tr('chat.signInMessage')}
          actionLabel={tr('chat.signIn')}
          onAction={() => openHref(router, '/login')}
        />
      )}
    </Screen>
  )
}
