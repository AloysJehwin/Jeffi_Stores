// A failure the tasks routes answer with its status: `key` names the message in admin.tasks api.*, `code` is for the UI.

export class TaskError extends Error {
  constructor(
    public status: number,
    public key: string,
    public values?: Record<string, string | number>,
    public code?: string
  ) {
    super(key)
    this.name = 'TaskError'
  }
}

/** Postgres unique and foreign-key violations as a TaskError; anything else is rethrown as is. */
export function pgToTaskError(err: unknown, conflictKey = 'conflict', values?: Record<string, string | number>): never {
  const code = (err as { code?: string })?.code
  if (code === '23505') throw new TaskError(409, conflictKey, values)
  if (code === '23503') throw new TaskError(400, 'invalidReference')
  throw err
}
