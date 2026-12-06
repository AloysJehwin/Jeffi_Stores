import { useEffect } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Laptop, Smartphone } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { listBusinessSessions, revokeAllBusinessSessions, revokeBusinessSession, type BusinessSession } from '../../src/api/business'
import { useBusiness, useSignOut } from '../../src/components/account/hooks'
import { useAuthStore } from '../../src/stores/authStore'
import { getTranslations } from '../../src/i18n'
import { fmtDate } from '../../src/lib/format'
import { Badge, BodySmall, Button, Card, EmptyState, ListGroup, ListRow, ListSkeleton, Screen, TextButton, confirm, toast } from '../../src/ui'

// The business portal's signed-in devices: each active session, revoke one or all.

function deviceLabel(s: BusinessSession): { name: string; mobile: boolean } {
  const tr = getTranslations('mobile.security')
  const ua = s.user_agent || ''
  const platform = (s.ua_platform || '').replace(/"/g, '')
  const os = /android/i.test(ua) || platform === 'Android' ? 'Android'
    : /iphone|ipad|ios/i.test(ua) || platform === 'iOS' ? 'iOS'
    : /windows/i.test(ua) || platform === 'Windows' ? 'Windows'
    : /mac os|macintosh/i.test(ua) || platform === 'macOS' ? 'Mac'
    : /linux/i.test(ua) ? 'Linux'
    : platform || tr('unknownDevice')
  const app = /jeffistoresapp|okhttp|expo|cfnetwork|dalvik/i.test(ua) && !/mozilla/i.test(ua)
  const browser = /edg\//i.test(ua) ? 'Edge' : /chrome\//i.test(ua) ? 'Chrome' : /firefox\//i.test(ua) ? 'Firefox' : /safari\//i.test(ua) ? 'Safari' : null
  const name = app ? tr('appOn', { os }) : browser ? tr('browserOn', { browser, os }) : os
  return { name, mobile: os === 'Android' || os === 'iOS' }
}

const when = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export default function SessionsScreen() {
  const tr = useTranslations('mobile.security')
  const router = useRouter()
  const qc = useQueryClient()
  const signOut = useSignOut()
  const isLoading = useAuthStore(s => s.isLoading)
  const { isBusiness } = useBusiness()

  useEffect(() => {
    if (!isLoading && !isBusiness) router.replace('/(tabs)/account')
  }, [isLoading, isBusiness, router])

  const q = useQuery({ queryKey: ['business-sessions'], queryFn: listBusinessSessions, enabled: isBusiness })
  const sessions = q.data ?? []

  const revoke = async (s: BusinessSession) => {
    const ok = await confirm({
      title: s.current ? tr('confirmCurrentTitle') : tr('confirmOtherTitle'),
      message: s.current ? tr('confirmCurrentMessage') : tr('confirmOtherMessage'),
      confirmLabel: tr('signOut'),
      destructive: true,
    })
    if (!ok) return
    try {
      await revokeBusinessSession(s.id)
      if (s.current) return signOut()
      toast.success(tr('signedOut'))
      qc.invalidateQueries({ queryKey: ['business-sessions'] })
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : tr('signOutDeviceFailed'))
    }
  }

  const revokeAll = async () => {
    const ok = await confirm({
      title: tr('allTitle'),
      message: tr('allMessage'),
      confirmLabel: tr('all'),
      destructive: true,
    })
    if (!ok) return
    try {
      await revokeAllBusinessSessions()
      await signOut()
      router.replace('/(tabs)/account')
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : tr('signOutFailed'))
    }
  }

  return (
    <Screen
      title={tr('title')}
      loading={isLoading || q.isLoading}
      skeleton={<ListSkeleton />}
      error={q.error}
      onRetry={() => q.refetch()}
      refreshing={q.isRefetching}
      onRefresh={() => q.refetch()}
    >
      <BodySmall className="mb-4">{tr('intro')}</BodySmall>
      {sessions.length === 0 ? (
        <Card padded={false}>
          <EmptyState icon={Smartphone} title={tr('empty')} />
        </Card>
      ) : (
        <ListGroup>
          {sessions.map(s => {
            const d = deviceLabel(s)
            const seen = when(s.last_seen_at)
            const lastActive = s.ip_address ? tr('lastActiveIp', { time: seen, ip: s.ip_address }) : tr('lastActive', { time: seen })
            return (
              <ListRow
                key={s.id}
                title={d.name}
                subtitle={`${lastActive}\n${tr('signedIn', { time: when(s.created_at) })}`}
                icon={d.mobile ? Smartphone : Laptop}
                chevron={false}
                trailing={
                  <View className="items-end gap-1">
                    {s.current ? <Badge label={tr('thisDevice')} tone="success" size="sm" /> : null}
                    <TextButton label={tr('signOut')} tone="danger" onPress={() => revoke(s)} />
                  </View>
                }
              />
            )
          })}
        </ListGroup>
      )}
      {sessions.length > 0 && <Button label={tr('all')} variant="outline" className="mt-6" onPress={revokeAll} />}
    </Screen>
  )
}
