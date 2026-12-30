/** pdfjs 6 calls Promise.withResolvers, which Node 20 lacks, and the app images run Node 20. Call it before opening a PDF. */
export function ensureWithResolvers(): void {
  const P = Promise as PromiseConstructor & { withResolvers?: unknown }
  if (typeof P.withResolvers === 'function') return
  P.withResolvers = function <T>() {
    let resolve!: (value: T | PromiseLike<T>) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }
}
