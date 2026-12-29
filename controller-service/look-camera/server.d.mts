// Types of server.mjs, for the tests.
import type { Server } from 'node:http'

export declare function tokenOk(header: string | undefined, key: Buffer | null, now?: number): boolean
export declare function requestOf(body: unknown, hosts: string[]): { url: string; allow: string[]; sizes: string[]; maxHeight: number } | null
export declare function memoryPeakMb(): number | null
export declare function startCamera(env?: Record<string, string | undefined>): Server
