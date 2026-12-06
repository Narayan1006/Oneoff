export function createIdempotencyKey(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  // Fallback for older test runtimes
  const rand = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return `${rand()}${rand()}-${rand()}-4${rand().slice(1)}-${rand()}-${rand()}${rand()}${rand()}`;
}

/**
 * Generates one UUID per logical confirm attempt and reuses that same key
 * across retries of the same attempt until the attempt is cleared.
 */
export class IdempotencyAttemptManager {
  private readonly keys = new Map<string, string>();

  getKeyForAttempt(attemptId: string): string {
    const existing = this.keys.get(attemptId);
    if (existing) {
      return existing;
    }
    const created = createIdempotencyKey();
    this.keys.set(attemptId, created);
    return created;
  }

  clearAttempt(attemptId: string): void {
    this.keys.delete(attemptId);
  }
}
