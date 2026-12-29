// Types of chrome.mjs, for the tests.
import type { Readable, Writable } from 'node:stream'

export interface Size { width: number; height: number; mobile: boolean; most: number }
export declare const SIZES: { phone: Size; computer: Size }
export declare const MEASURE: string
export declare function hostAllowed(url: string, hosts: string[]): boolean
export declare function resolverRules(hosts: string[]): string
export declare function screenTops(height: number, screen: number, most: number): number[]
export declare class Pipe {
  constructor(write: Pick<Writable, 'write'>, read: Pick<Readable, 'on'>)
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<any>
  on(method: string, f: (params: any, sessionId?: string) => void): () => void
  close(err: Error): void
}
export declare function shoot(o: { url: string; allow: string[]; sizes?: (keyof typeof SIZES)[]; maxHeight?: number; timeoutMs?: number; chrome?: string; sandbox?: boolean }): Promise<{ shots: unknown[]; blocked: string[] }>
