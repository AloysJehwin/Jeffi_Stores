// Errors a node throws in the items engine; the engine applies the node's onError setting and retries.

export class NodeError extends Error {
  description?: string
  itemIndex?: number
  /** A Stop and Error node: never retried, never continued. */
  fatal?: boolean
  constructor(message: string, opts: { description?: string; itemIndex?: number; fatal?: boolean } = {}) {
    super(message)
    this.name = 'NodeError'
    this.description = opts.description
    this.itemIndex = opts.itemIndex
    this.fatal = opts.fatal
  }
}

/** An expression that failed: which parameter and item, and why. */
export class ExpressionError extends NodeError {
  constructor(message: string, opts: { parameter?: string; itemIndex?: number; description?: string } = {}) {
    super(opts.parameter ? `${opts.parameter}: ${message}` : message, opts)
    this.name = 'ExpressionError'
  }
}
