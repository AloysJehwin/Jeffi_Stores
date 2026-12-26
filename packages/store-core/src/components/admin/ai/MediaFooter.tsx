'use client'

import { Check, Loader2, Sparkles, type LucideIcon } from 'lucide-react'
import { FormButton } from '@/components/admin/kit'
import { useMainButton } from './useMade'

interface Action {
  label: string
  onClick: () => void
}

interface Props {
  /** The big button. Once `again` is there it must cost nothing: people press it to use what they see. */
  main: Action & { icon?: LucideIcon }
  /** Another paid round, quiet and with its price; until then its place is Close. */
  again?: Action
  /** The words of the round being made: both buttons wait for it. */
  running?: string | null
  closeLabel: string
  onClose: () => void
}

/** The buttons of an AI picture or video pop-up: a fragment, because the dialog's footer lays out its own children. */
export default function MediaFooter({ main, again, running, closeLabel, onClose }: Props) {
  const id = useMainButton(!!running, !!again || !!running)
  const Icon = main.icon ?? (again ? Check : Sparkles)
  const spinner = <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
  return (
    <>
      {again ? (
        <FormButton key="again" type="button" variant="secondary" disabled={!!running} onClick={again.onClick} className="max-md:w-full">
          {running ? spinner : <Sparkles className="h-4 w-4 shrink-0" />}
          {running || again.label}
        </FormButton>
      ) : (
        <FormButton key="close" type="button" variant="secondary" onClick={onClose}>
          {closeLabel}
        </FormButton>
      )}
      <FormButton key="main" id={id} type="button" disabled={!!running} onClick={main.onClick} className={again ? 'max-md:w-full' : ''}>
        {running && !again ? spinner : <Icon className="h-4 w-4 shrink-0" />}
        {(!again && running) || main.label}
      </FormButton>
    </>
  )
}
