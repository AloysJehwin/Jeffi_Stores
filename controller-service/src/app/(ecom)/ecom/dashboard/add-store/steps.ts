export type Stage = 'details' | 'review' | 'pay' | 'live' | 'done'

/** The steps to a live store and the one in hand (ids.length once live); without payments there is no payment step. */
export function storeTrack(stage: Stage, payments: boolean) {
  const ids: Exclude<Stage, 'done'>[] = payments ? ['details', 'review', 'pay', 'live'] : ['details', 'review', 'live']
  const at = stage === 'done' ? ids.length : ids.indexOf(stage === 'pay' && !payments ? 'live' : stage)
  return { ids, at }
}
