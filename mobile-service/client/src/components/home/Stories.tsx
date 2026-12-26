import { useEffect, useId } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Gradient, Text } from '../../ui'
import { Image } from 'expo-image'
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg'
import { useTranslations } from 'use-intl'
import { GUTTER, SectionHeading } from './layout'
import { useImageSource } from '../../hooks/useImageSource'
import { isGroupSeen, openStories, useStoryStore } from '../../stores/storyStore'
import { accent, useTokens } from '../../theme'
import type { SectionProps, StoriesData, StoryGroup } from '../../types/home'
import { RTL } from '../../ui/rtl'

// A row of story rings; tapping one opens the full-screen viewer (StoryViewerHost at the root). Like the
// web's grid-auto-cols-[minmax(…,1fr)] row, a few groups share the full width and many scroll.

const RING = 68
const STROKE = 2.5
const INSET = 2.5 // gap between the ring and the cover
const CELL = RING + 8
const GAP = 12
const FADE = GUTTER * 2

export default function Stories({ section, data }: SectionProps) {
  const tr = useTranslations('mobile.stories')
  const groups = (data.extras[section.id] as StoriesData | undefined)?.groups ?? []
  const seen = useStoryStore(s => s.seen)
  const hydrateSeen = useStoryStore(s => s.hydrateSeen)
  useEffect(() => {
    hydrateSeen()
  }, [hydrateSeen])
  if (groups.length === 0) return null

  return (
    <View className="bg-surface px-4 pb-6 pt-8">
      <SectionHeading
        eyebrow={section.copy.eyebrow ?? tr('eyebrow')}
        title={section.copy.title ?? tr('title')}
        titleClassName="font-display text-xl font-extrabold text-foreground"
        className="mb-4"
      />
      <Row groups={groups} seen={seen} />
    </View>
  )
}

// Cells grow to share the row and scroll once they overflow; the edges fade only where more rings hide.
function Row({ groups, seen }: { groups: StoryGroup[]; seen: Record<string, number> }) {
  const t = useTokens()
  const x = useSharedValue(0)
  const viewport = useSharedValue(0)
  const content = useSharedValue(0)
  const rtl = RTL
  const onScroll = useAnimatedScrollHandler(e => {
    // From the first ring in both directions: the start fade sits where the row starts.
    x.value = rtl ? Math.max(0, e.contentSize.width - e.layoutMeasurement.width - e.contentOffset.x) : e.contentOffset.x
  })
  const leftFade = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, FADE], [0, 1], Extrapolation.CLAMP) }))
  const rightFade = useAnimatedStyle(() => ({
    opacity: interpolate(content.value - viewport.value - x.value, [1, FADE], [0, 1], Extrapolation.CLAMP),
  }))

  return (
    <View style={{ marginHorizontal: -GUTTER }}>
      <Animated.ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onLayout={e => {
          viewport.value = e.nativeEvent.layout.width
        }}
        onContentSizeChange={w => {
          content.value = w
        }}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: GUTTER, gap: GAP }}
      >
        {groups.map((group, i) => (
          <Ring key={group.id} group={group} seen={isGroupSeen(seen, group)} onPress={() => openStories(groups, i)} />
        ))}
      </Animated.ScrollView>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, width: FADE }, leftFade]}>
        <Gradient dir="r" stops={[[0, t.surface], [1, t.surface, 0]]} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', right: 0, top: 0, bottom: 0, width: FADE }, rightFade]}>
        <Gradient dir="l" stops={[[0, t.surface], [1, t.surface, 0]]} />
      </Animated.View>
    </View>
  )
}

function Ring({ group, seen, onPress }: { group: StoryGroup; seen: boolean; onPress: () => void }) {
  const tr = useTranslations('mobile.stories')
  const gid = `ring${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const inner = RING - 2 * (STROKE + INSET)
  const cover = useImageSource()(group.cover, inner)
  return (
    <Pressable
      onPress={onPress}
      style={{ flexGrow: 1, flexBasis: CELL }}
      className="items-center"
      accessibilityRole="button"
      accessibilityLabel={seen ? tr('ring', { title: group.title }) : tr('ringNew', { title: group.title })}
    >
      <View style={{ width: RING, height: RING }} className="items-center justify-center">
        {seen ? (
          <View style={[StyleSheet.absoluteFill, { borderRadius: RING / 2, borderWidth: STROKE }]} className="border-border-secondary" />
        ) : (
          <Svg style={StyleSheet.absoluteFill} width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`}>
            <Defs>
              <LinearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={accent[400]} />
                <Stop offset="1" stopColor={accent[700]} />
              </LinearGradient>
            </Defs>
            <Circle cx={RING / 2} cy={RING / 2} r={(RING - STROKE) / 2} stroke={`url(#${gid})`} strokeWidth={STROKE} fill="none" />
          </Svg>
        )}
        <View style={{ width: inner, height: inner, borderRadius: inner / 2 }} className="overflow-hidden bg-surface-secondary">
          <Image recyclingKey={group.cover} source={cover} style={{ width: inner, height: inner }} contentFit="cover" transition={200} />
        </View>
      </View>
      <Text
        numberOfLines={1}
        className={`mt-1.5 self-stretch text-center text-xs ${seen ? 'text-foreground-muted' : 'font-semibold text-foreground'}`}
      >
        {group.title}
      </Text>
    </Pressable>
  )
}
