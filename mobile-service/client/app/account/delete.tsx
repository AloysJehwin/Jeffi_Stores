import { useState } from 'react'
import { Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Trash2, TriangleAlert } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { useRequireAuth, useSignOut } from '../../src/components/account/hooks'
import { checkAccountDeletion, deleteAccount, type DeletionBlocker } from '../../src/api/account'
import { sitePageUrl } from '../../src/lib/links'
import { BodySmall, Button, Card, confirm, notify, Notice, Screen, Skeleton, Text, TextButton, TextField } from '../../src/ui'

// Account deletion, as on the web account page (controller-service components/visitor/account/DeleteAccountCard.tsx).

// i18n-keys: mobile.deleteAccount.items.*
const DELETED = ['profile', 'addresses', 'cart', 'reviews', 'loyalty', 'history']

export default function DeleteAccountScreen() {
  const tr = useTranslations('mobile.deleteAccount')
  const common = useTranslations('common')
  useRequireAuth()
  const router = useRouter()
  const signOut = useSignOut()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [late, setLate] = useState<DeletionBlocker[]>([])
  const { data, isLoading } = useQuery({ queryKey: ['account-deletion'], queryFn: checkAccountDeletion })
  const blockers = late.length ? late : data?.blockers || []
  const ready = typed === 'DELETE' && !blockers.length && !busy
  // The server's sentence is English. i18n-keys: mobile.deleteAccount.blockers.*
  const blockerText = (b: DeletionBlocker) => {
    const key = `blockers.${b.kind.replace(/_(\w)/g, (_m, c: string) => c.toUpperCase())}`
    return tr.has(key) ? tr(key, { count: b.count }) : b.message
  }

  async function askToDelete() {
    if (await confirm({ title: tr('confirmTitle'), message: tr('confirmMessage'), confirmLabel: common('actions.delete'), destructive: true })) run()
  }

  async function run() {
    setBusy(true)
    try {
      const res = await deleteAccount()
      if (!res.ok) {
        if (res.data.blockers) setLate(res.data.blockers)
        notify(tr('failedTitle'), res.data.error || tr('tryAgain'))
        return
      }
      await signOut()
      router.replace('/')
      notify(tr('deletedTitle'), tr('deletedMessage'))
    } catch {
      notify(tr('networkTitle'), tr('networkMessage'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen title={tr('title')} mode="keyboard" contentClassName="gap-4">
      <Card className="gap-3">
        <BodySmall>{tr('intro')}</BodySmall>
        <View className="gap-1.5">
          {DELETED.map(item => (
            <View key={item} className="flex-row gap-2">
              <Text className="text-sm text-foreground-muted">•</Text>
              <Text className="flex-1 text-sm text-foreground">{tr(`items.${item}`)}</Text>
            </View>
          ))}
        </View>
        {!!data?.retainedOrders && (
          <BodySmall>{tr('retained', { count: Number(data.retainedOrders) })}</BodySmall>
        )}
        <TextButton label={tr('policy')} onPress={() => Linking.openURL(sitePageUrl('/legal/account-deletion'))} />
      </Card>

      {isLoading ? (
        // The confirm step: field label, input, button.
        <View className="gap-3">
          <Skeleton height={13} width={150} />
          <Skeleton height={56} rounded="rounded-field" />
          <Skeleton height={56} rounded="rounded-field" />
        </View>
      ) : blockers.length ? (
        <Notice tone="warning" icon={TriangleAlert}>
          <View className="gap-1">
            {blockers.map(b => (
              <Text key={b.kind} className="text-sm leading-5 text-orange-800 dark:text-orange-300">
                {blockerText(b)}
              </Text>
            ))}
          </View>
        </Notice>
      ) : (
        <View className="gap-4">
          <TextField label={tr('typeLabel')} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} placeholder="DELETE" />
          <Button label={tr('button')} icon={Trash2} variant="destructive" loading={busy} disabled={!ready} haptics onPress={askToDelete} />
        </View>
      )}
    </Screen>
  )
}
