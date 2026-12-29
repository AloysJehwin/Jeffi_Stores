import { createRequire } from 'node:module'
import { configure, getConfig } from '@testing-library/react'

// findBy… and waitFor… answer as soon as the page shows something. React runs that render's effects (listeners, callbacks) a
// moment later, and on a busy machine a test used to be faster than they were. Now both also wait until React has nothing
// left to do; a quarter of a second at most, for what never stops.
const { unstable_scheduleCallback: schedule, unstable_IdlePriority: IDLE } = createRequire(import.meta.url)('scheduler')
// The real ones, under fake timers too.
const later = setTimeout
const stop = clearTimeout

const settled = () =>
  new Promise<void>(done => {
    const cap = later(done, 250)
    schedule(IDLE, () => {
      stop(cap)
      done()
    })
  })

export function waitForReact() {
  const { asyncWrapper } = getConfig()
  configure({
    // How long they look: the library's one second is too short on the slowest CI machine. Only a failing test waits it out.
    asyncUtilTimeout: 5_000,
    asyncWrapper: cb =>
      asyncWrapper(async () => {
        const found = await cb()
        await settled()
        return found
      }),
  })
}
