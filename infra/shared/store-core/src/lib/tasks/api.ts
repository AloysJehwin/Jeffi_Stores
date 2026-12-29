import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import type { ZodType } from 'zod'
import type { TeamViewer } from '@/lib/team-hub/types'
import { TaskError } from './errors'

// i18n-keys: admin.tasks.api.*
// Shared by the tasks routes: errors as JSON in the caller's language and zod-checked bodies.

export async function taskText(key: string, values?: Record<string, string | number>): Promise<string> {
  const t = await getTranslations('admin.tasks')
  return t(`api.${key}`, values)
}

export async function taskError(err: unknown, label = 'tasks'): Promise<NextResponse> {
  if (err instanceof TaskError) {
    return NextResponse.json({ error: await taskText(err.key, err.values), ...(err.code ? { code: err.code } : {}) }, { status: err.status })
  }
  console.error(`[${label}]`, err)
  return NextResponse.json({ error: await taskText('failed') }, { status: 500 })
}

/** A zod message that names an api.* key is shown in the caller's language; any other issue is "invalid request". */
export async function parseData<T>(raw: unknown, schema: ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: NextResponse }> {
  const r = schema.safeParse(raw)
  if (r.success) return { ok: true, data: r.data }
  const t = await getTranslations('admin.tasks')
  const code = r.error.issues[0]?.message
  const error = code && t.has(`api.${code}`) ? t(`api.${code}`) : t('api.invalidRequest')
  return { ok: false, res: NextResponse.json({ error }, { status: 400 }) }
}

export async function parseBody<T>(request: Request, schema: ZodType<T>) {
  return parseData(await request.json().catch(() => null), schema)
}

/** The query string as a plain object (repeated keys keep the last). */
export const queryOf = (request: { nextUrl: URL }): Record<string, string> => Object.fromEntries(request.nextUrl.searchParams)

export const viewerOf = (admin: { adminId: string; role: string; scopes: string[] }): TeamViewer => ({ id: admin.adminId, role: admin.role, scopes: admin.scopes })

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A route's [id] segment as a uuid; anything else is the given 404. */
export function idOf(id: string, notFoundKey: string): string {
  if (!UUID_RE.test(id)) throw new TaskError(404, notFoundKey)
  return id
}
