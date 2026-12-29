import { ResilienceRejectedError, timeoutError } from './errors'

export type Release = () => void

interface Waiter {
  grant: () => void
}

/** At most `max` calls in flight, then a bounded queue. */
export class Bulkhead {
  active = 0
  private queue: Waiter[] = []

  constructor(private readonly target: string) {}

  get queued() {
    return this.queue.length
  }

  private release(): Release {
    let done = false
    return () => {
      if (done) return
      done = true
      // The slot passes straight to the next in line, so `active` only drops when nobody waits.
      const next = this.queue.shift()
      if (next) next.grant()
      else this.active--
    }
  }

  /** A free slot now, or null: taken synchronously so an idle call starts in the same tick. */
  tryAcquire(max: number): Release | null {
    if (this.active >= max) return null
    this.active++
    return this.release()
  }

  wait(maxQueue: number, waitMs: number, signal?: AbortSignal | null): Promise<Release> {
    if (this.queue.length >= maxQueue) return Promise.reject(new ResilienceRejectedError(this.target, 'bulkhead_full'))
    if (signal?.aborted) return Promise.reject(signal.reason ?? timeoutError('aborted'))
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const leave = (err: unknown) => {
        this.queue.splice(this.queue.indexOf(waiter), 1)
        cleanup()
        reject(err)
      }
      const onAbort = () => leave(signal!.reason ?? timeoutError('aborted'))
      const cleanup = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      const waiter: Waiter = {
        grant: () => {
          cleanup()
          resolve(this.release())
        },
      }
      this.queue.push(waiter)
      signal?.addEventListener('abort', onAbort, { once: true })
      if (waitMs > 0) timer = setTimeout(() => leave(new ResilienceRejectedError(this.target, 'bulkhead_full')), waitMs)
    })
  }
}
