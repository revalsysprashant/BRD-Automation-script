export interface RetryOptions {
  /** Total attempts including the first (default 3). */
  attempts?: number;
  /** Initial delay in ms (default 500). */
  initialDelayMs?: number;
  /** Multiplier for exponential backoff (default 2). */
  factor?: number;
  /** Max delay between attempts in ms (default 8000). */
  maxDelayMs?: number;
  /** Optional predicate: return false to stop retrying. */
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  /** Called before each retry (after a failure). */
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry an async function with exponential backoff.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? 3;
  const initialDelayMs = options.initialDelayMs ?? 500;
  const factor = options.factor ?? 2;
  const maxDelayMs = options.maxDelayMs ?? 8000;
  const shouldRetry = options.shouldRetry ?? (() => true);

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !shouldRetry(error, attempt)) {
        break;
      }
      const delayMs = Math.min(
        maxDelayMs,
        Math.round(initialDelayMs * factor ** (attempt - 1)),
      );
      options.onRetry?.(error, attempt, delayMs);
      await sleep(delayMs);
    }
  }
  throw lastError;
}

export function backoffDelayMs(
  attempt: number,
  initialDelayMs = 500,
  factor = 2,
  maxDelayMs = 8000,
): number {
  return Math.min(
    maxDelayMs,
    Math.round(initialDelayMs * factor ** Math.max(0, attempt - 1)),
  );
}
