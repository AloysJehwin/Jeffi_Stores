import { useRef, useState } from 'react'
import { TextInput, View, type AccessibilityActionEvent, type TextInputEndEditingEvent, type TextInputInstance } from 'react-native'
import { Minus, Plus } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { useTokens } from '../theme'
import { IconButton } from './Button'
import Spinner from './Spinner'
import { cn } from './cn'

/** − qty + for quantity pickers; the value can be typed in place. Without the step handlers it's a compact number field. */
export function Stepper({
  value,
  defaultValue,
  onChangeText,
  onEndEditing,
  onDecrement,
  onIncrement,
  canDecrement = true,
  canIncrement = true,
  decimal,
  busy,
  disabled,
  itemName,
  inputKey,
  width = 48,
  className,
}: {
  value?: string
  /** Uncontrolled; pair with `inputKey` to reset it when the committed value changes. */
  defaultValue?: string
  onChangeText?: (raw: string) => void
  onEndEditing?: (e: TextInputEndEditingEvent) => void
  onDecrement?: () => void
  onIncrement?: () => void
  canDecrement?: boolean
  canIncrement?: boolean
  decimal?: boolean
  /** A save in flight: the value is swapped for a spinner. */
  busy?: boolean
  disabled?: boolean
  /** Added to the buttons' labels ("Decrease quantity for …"). */
  itemName?: string
  inputKey?: string
  /** Width of the value. */
  width?: number
  className?: string
}) {
  const t = useTokens()
  const [focused, setFocused] = useState(false)
  const input = useRef<TextInputInstance>(null)
  const tr = useTranslations('mobile.ui')
  const quantityLabel = itemName ? tr('stepper.quantityFor', { name: itemName }) : tr('stepper.quantity')
  const steps = !!(onDecrement || onIncrement)
  const locked = !!(disabled || busy)
  // Screen readers get one adjustable control: swipe up/down steps it, double tap opens the field.
  const onAction = (e: AccessibilityActionEvent) => {
    const name = e.nativeEvent.actionName
    if (name === 'increment' && !locked && canIncrement) onIncrement?.()
    else if (name === 'decrement' && !locked && canDecrement) onDecrement?.()
    else if (name === 'activate' && !locked) input.current?.focus()
  }
  const a11y = steps
    ? {
        accessible: true,
        accessibilityRole: 'adjustable' as const,
        accessibilityLabel: quantityLabel,
        accessibilityValue: { text: value ?? defaultValue ?? '' },
        accessibilityState: { disabled: !!disabled, busy: !!busy },
        accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }, { name: 'activate', label: tr('stepper.edit') }],
        onAccessibilityAction: onAction,
      }
    : {}
  return (
    <View
      {...a11y}
      className={cn(
        'h-11 flex-row items-center self-start rounded-full border-2',
        steps ? 'px-0.5' : 'px-3',
        focused ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/20' : 'border-border-secondary bg-surface',
        disabled && 'opacity-50',
        className,
      )}
    >
      {steps ? (
        <IconButton icon={Minus} label={itemName ? tr('stepper.decreaseFor', { name: itemName }) : tr('stepper.decrease')} size="sm" onPress={onDecrement} disabled={disabled || busy || !canDecrement} />
      ) : null}
      {busy ? (
        <View style={{ width }} className="items-center">
          <Spinner size="small" fill={false} />
        </View>
      ) : (
        <TextInput
          ref={input}
          key={inputKey}
          value={value}
          defaultValue={defaultValue}
          onChangeText={onChangeText}
          onEndEditing={onEndEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          editable={!disabled}
          keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
          selectTextOnFocus
          accessibilityLabel={quantityLabel}
          placeholderTextColor={t.foregroundMuted}
          // Android's default input padding is uneven top and bottom, which lifted the number off the buttons' centre.
          style={{ width, fontVariant: ['tabular-nums'], paddingVertical: 0, includeFontPadding: false, textAlignVertical: 'center' }}
          className="h-full text-center font-inter text-base font-semibold text-foreground"
        />
      )}
      {steps ? (
        <IconButton icon={Plus} label={itemName ? tr('stepper.increaseFor', { name: itemName }) : tr('stepper.increase')} size="sm" onPress={onIncrement} disabled={disabled || busy || !canIncrement} />
      ) : null}
    </View>
  )
}
