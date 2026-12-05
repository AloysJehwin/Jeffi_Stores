import type { OutreachProgramState } from './types'

/** One of the program's test numbers: reached while live outreach is off, and called outside the calling window. */
export const isTestNumber = (state: Pick<OutreachProgramState, 'test_numbers'> | null | undefined, phone: string): boolean =>
  !!state && (state.test_numbers ?? []).includes(phone)

/** Live outreach on reaches everyone; off, only the program's test numbers. A missing state reaches no one. */
export const mayReach = (state: Pick<OutreachProgramState, 'enabled' | 'test_numbers'> | null | undefined, phone: string): boolean =>
  !!state && (state.enabled || isTestNumber(state, phone))
