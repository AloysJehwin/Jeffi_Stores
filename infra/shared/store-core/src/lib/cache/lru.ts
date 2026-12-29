// The in-process tier: bounded by count and size, short lived, evictable by tag.

type Item = { value: string; expiresAt: number; tags: string[] }

export class Lru {
  private items = new Map<string, Item>()
  private chars = 0

  constructor(
    private maxEntries: number,
    private maxChars: number,
    private now: () => number = Date.now
  ) {}

  get size(): number {
    return this.items.size
  }

  get(key: string): string | undefined {
    const item = this.items.get(key)
    if (!item) return undefined
    if (item.expiresAt <= this.now()) {
      this.delete(key)
      return undefined
    }
    this.items.delete(key)
    this.items.set(key, item)
    return item.value
  }

  set(key: string, value: string, ttlMs: number, tags: string[] = []): void {
    this.delete(key)
    if (ttlMs <= 0 || value.length > this.maxChars) return
    this.items.set(key, { value, expiresAt: this.now() + ttlMs, tags })
    this.chars += value.length
    for (const oldest of this.items.keys()) {
      if (this.items.size <= this.maxEntries && this.chars <= this.maxChars) break
      this.delete(oldest)
    }
  }

  delete(key: string): void {
    const item = this.items.get(key)
    if (!item) return
    this.chars -= item.value.length
    this.items.delete(key)
  }

  deleteByTag(tag: string): void {
    for (const [key, item] of this.items) {
      if (item.tags.includes(tag)) this.delete(key)
    }
  }

  clear(): void {
    this.items.clear()
    this.chars = 0
  }
}
