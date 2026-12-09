import { describe, expect, it, vi } from 'vitest';
import { backoffDelayMs, withRetry } from '../src/utils/retry.js';

describe('backoffDelayMs', () => {
  it('grows exponentially and caps', () => {
    expect(backoffDelayMs(1, 100, 2, 1000)).toBe(100);
    expect(backoffDelayMs(2, 100, 2, 1000)).toBe(200);
    expect(backoffDelayMs(3, 100, 2, 1000)).toBe(400);
    expect(backoffDelayMs(10, 100, 2, 1000)).toBe(1000);
  });
});

describe('withRetry', () => {
  it('returns on first success', async () => {
    const fn = vi.fn(async () => 42);
    await expect(withRetry(fn, { attempts: 3, initialDelayMs: 1 })).resolves.toBe(
      42,
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries then succeeds', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('fail-1'))
      .mockRejectedValueOnce(new Error('fail-2'))
      .mockResolvedValueOnce('ok');

    await expect(
      withRetry(fn, { attempts: 3, initialDelayMs: 1, factor: 1 }),
    ).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('throws after exhausting attempts', async () => {
    const fn = vi.fn(async () => {
      throw new Error('always');
    });
    await expect(
      withRetry(fn, { attempts: 3, initialDelayMs: 1, factor: 1 }),
    ).rejects.toThrow('always');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('stops when shouldRetry returns false', async () => {
    const fn = vi.fn(async () => {
      throw new Error('fatal');
    });
    await expect(
      withRetry(fn, {
        attempts: 5,
        initialDelayMs: 1,
        shouldRetry: () => false,
      }),
    ).rejects.toThrow('fatal');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
