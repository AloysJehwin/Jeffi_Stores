/** What the reliability stores need from a database: one parameterised query. */
export type Query = (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>

export const errorText = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 500)
