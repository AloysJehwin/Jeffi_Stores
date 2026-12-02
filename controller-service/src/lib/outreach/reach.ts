import type { OutreachProgramState } from './types'

/** Live outreach on reaches everyone; off, only the program's test numbers. A missing state reaches no one. */
export const mayReach = (state: Pick<OutreachProgramState, 'enabled' | 'test_numbers'> | null | undefined, phone: string): boolean =>
  !!state && (state.enabled || (state.test_numbers ?? []).includes(phone))
