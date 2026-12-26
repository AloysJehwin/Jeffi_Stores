import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { BodySmall, Button, Caption, Card, ErrorState, IconButton, Screen, ScreenHeader, Skeleton, Subheading, Text, TintedIcon } from '../../src/ui'
import { DEFAULT_POLICY_ICON, POLICY_ICONS, openPolicyPdf } from '../../src/components/info/policy'
import { listPolicies } from '../../src/api/info'
import { openHref } from '../../src/lib/links'
import { money } from '../../src/lib/format'
import { useStoreIsIndia } from '../../src/stores/regionStore'

// Mirror of controller-service app/(marketing)/legal/page.tsx at the mobile breakpoint.

// i18n-keys: mobile.legal.subscriptions.*
const SUBSCRIPTION_TERMS = ['renew', 'manage', 'digital', 'physical', 'mandate']
// The most a mandate charges per cycle without a fresh approval (Razorpay's rule, in rupees).
const MANDATE_CAP = 15000

// Policy cards: icon, title, two-line summary, date, download column.
function PoliciesLoading() {
  return (
    <View className="gap-4">
      {Array.from({ length: 5 }).map((_, i) => (
        <Card key={i} padded={false} className="flex-row">
          <View className="flex-1 flex-row items-start gap-4 p-4">
            <Skeleton width={40} height={40} rounded="rounded-lg" />
            <View className="flex-1 gap-1.5">
              <Skeleton height={14} width="55%" />
              <Skeleton height={10} width="95%" rounded="rounded" />
              <Skeleton height={10} width="70%" rounded="rounded" />
              <Skeleton height={10} width={110} rounded="rounded" className="mt-1.5" />
            </View>
          </View>
          <View className="items-center justify-center border-l border-border-default px-3">
            <Skeleton width={20} height={20} rounded="rounded" />
          </View>
        </Card>
      ))}
    </View>
  )
}

export default function LegalIndexScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.legal')
  const isIndia = useStoreIsIndia()
  const { data: policies, isLoading, isError, refetch } = useQuery({ queryKey: ['legal-policies'], queryFn: listPolicies, staleTime: 3_600_000 })

  return (
    <Screen header={<ScreenHeader title={tr('title')} />} contentClassName="gap-8" scrollProps={{ showsVerticalScrollIndicator: false }}>
      <BodySmall className="-mb-4">{tr('intro')}</BodySmall>

      {isLoading ? (
        <PoliciesLoading />
      ) : isError || !policies ? (
        <ErrorState title={tr('loadFailed')} message={tr('tryAgain')} onRetry={() => refetch()} />
      ) : (
        <View className="gap-4">
          {policies.map(policy => (
            <Card key={policy.slug} padded={false} className="flex-row">
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`/legal/${policy.slug}`)}
                className="min-w-0 flex-1 flex-row items-start gap-4 rounded-l-panel p-4 active:bg-surface-secondary"
              >
                <View className="h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 dark:bg-primary-900/20">
                  <TintedIcon icon={POLICY_ICONS[policy.slug] ?? DEFAULT_POLICY_ICON} size={20} strokeWidth={1.75} className="text-primary-600 dark:text-primary-400" />
                </View>
                <View className="min-w-0 flex-1">
                  <Text className="text-[15px] font-bold text-foreground">{policy.title}</Text>
                  <BodySmall numberOfLines={2} className="mt-0.5">
                    {policy.description}
                  </BodySmall>
                  <Caption className="mt-2">{tr('updated', { date: policy.lastUpdated })}</Caption>
                </View>
              </Pressable>
              <View className="items-center justify-center border-l border-border-default px-1">
                <IconButton icon={Download} label={tr('download', { title: policy.title })} onPress={() => openPolicyPdf(policy.slug)} />
              </View>
            </Card>
          ))}
        </View>
      )}

      {/* Subscriptions run on Razorpay mandates, which only Indian stores have. */}
      {isIndia ? (
      <Card>
        <Subheading className="mb-2">{tr('subscriptions.title')}</Subheading>
        <View className="gap-1.5">
          {SUBSCRIPTION_TERMS.map(term => (
            <View key={term} className="flex-row pl-1">
              <Text className="w-4 text-sm text-foreground-secondary">•</Text>
              <Text className="flex-1 text-sm text-foreground-secondary">{tr(`subscriptions.${term}`, { amount: money(MANDATE_CAP, 'whole') })}</Text>
            </View>
          ))}
        </View>
        <Caption className="mt-3">
          {tr.rich('subscriptions.fullTerms', {
            terms: chunks => (
              <Text accessibilityRole="link" className="font-semibold text-primary-600 dark:text-primary-400" onPress={() => router.push('/legal/terms-and-conditions')}>
                {chunks}
              </Text>
            ),
            returns: chunks => (
              <Text accessibilityRole="link" className="font-semibold text-primary-600 dark:text-primary-400" onPress={() => router.push('/legal/return-refund-policy')}>
                {chunks}
              </Text>
            ),
          })}
        </Caption>
      </Card>
      ) : null}

      <Card className="items-center">
        <BodySmall className="mb-4 text-center">{tr('cantFind')}</BodySmall>
        <Button label={tr('contactSupport')} size="md" onPress={() => openHref(router, '/support')} />
      </Card>
    </Screen>
  )
}
