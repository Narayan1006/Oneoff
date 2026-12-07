import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import { mapApiError } from './errors';

describe('mapApiError', () => {
  const cases: Array<{ name: string; err: ApiError; expectedTo: string }> = [
    {
      name: 'COMPONENT_UNAVAILABLE',
      err: new ApiError(409, 'COMPONENT_UNAVAILABLE', 'Unavailable', 'req-1'),
      expectedTo: '/',
    },
    {
      name: 'NOT_DROPPED_YET',
      err: new ApiError(409, 'NOT_DROPPED_YET', 'Component has not dropped yet.', 'req-2'),
      expectedTo: '/',
    },
    {
      name: 'ACTIVE_HOLD_EXISTS',
      err: new ApiError(409, 'ACTIVE_HOLD_EXISTS', 'Active hold exists.', 'req-3'),
      expectedTo: '/me/claims',
    },
    {
      name: 'QUOTA_EXCEEDED',
      err: new ApiError(409, 'QUOTA_EXCEEDED', 'Quota exceeded.', 'req-4'),
      expectedTo: '/me/claims',
    },
    {
      name: 'HOLD_EXPIRED',
      err: new ApiError(409, 'HOLD_EXPIRED', 'Hold expired.', 'req-5'),
      expectedTo: '/',
    },
    {
      name: '401 UNAUTHORIZED',
      err: new ApiError(401, 'UNAUTHORIZED', 'Authentication required.', 'req-6'),
      expectedTo: '/login',
    },
    {
      name: '429 RATE_LIMITED',
      err: new ApiError(429, 'RATE_LIMITED', 'Too many requests.', 'req-7', 5),
      expectedTo: '/',
    },
    {
      name: '503 LOCK_CONTENTION',
      err: new ApiError(503, 'LOCK_CONTENTION', 'Lock contention.', 'req-8', 2),
      expectedTo: '/',
    },
  ];

  it.each(cases)('maps $name to a specific message and next action', ({ err, expectedTo }) => {
    const mapped = mapApiError(err);
    expect(mapped.title).not.toBe('Request failed');
    expect(mapped.message.length).toBeGreaterThan(10);
    expect(mapped.actionLabel).toBeTruthy();
    expect(mapped.actionTo).toBe(expectedTo);
  });
});
