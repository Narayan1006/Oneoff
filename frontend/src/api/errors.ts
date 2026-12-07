import type { ApiError } from './client';

export interface MappedErrorInfo {
  title: string;
  message: string;
  actionLabel?: string;
  actionTo?: string;
  retryAfterSeconds?: number;
  requestId?: string;
}

function formatLocalDate(iso: unknown): string | null {
  if (typeof iso !== 'string' || !iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function mapApiError(err: unknown): MappedErrorInfo {
  if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'ApiError') {
    const apiErr = err as ApiError;
    const reqSuffix = apiErr.requestId ? ` (ref: ${apiErr.requestId})` : '';

    if (apiErr.status === 401 || apiErr.code === 'UNAUTHORIZED') {
      return {
        title: 'Session expired',
        message: 'Your session expired or you were signed out. Sign in again to continue.',
        actionLabel: 'Sign in',
        actionTo: '/login',
        requestId: apiErr.requestId,
      };
    }

    if (apiErr.status === 429 || apiErr.code === 'RATE_LIMITED') {
      const wait = apiErr.retryAfterSeconds ?? 5;
      return {
        title: 'Rate limit reached',
        message: `Too many requests. Please wait ${wait}s before trying again.${reqSuffix}`,
        actionLabel: 'Back to drops',
        actionTo: '/',
        retryAfterSeconds: wait,
        requestId: apiErr.requestId,
      };
    }

    if (apiErr.status === 503 || apiErr.code === 'LOCK_CONTENTION') {
      const wait = apiErr.retryAfterSeconds ?? 2;
      return {
        title: 'High demand right now',
        message: `Another request is holding the lock. Retry in ${wait}s.${reqSuffix}`,
        actionLabel: 'Browse other drops',
        actionTo: '/',
        retryAfterSeconds: wait,
        requestId: apiErr.requestId,
      };
    }

    switch (apiErr.code) {
      case 'COMPONENT_UNAVAILABLE':
        return {
          title: 'No longer available',
          message: 'This component was just claimed or acquired by another user.',
          actionLabel: 'Browse other drops',
          actionTo: '/',
          requestId: apiErr.requestId,
        };
      case 'ACTIVE_HOLD_EXISTS':
        return {
          title: 'Active hold exists',
          message: 'You already have an active hold. Confirm or cancel it first.',
          actionLabel: 'View your active hold',
          actionTo: '/me/claims',
          requestId: apiErr.requestId,
        };
      case 'QUOTA_EXCEEDED': {
        const nextSlot = formatLocalDate(apiErr.details?.nextSlotOpensAt);
        return {
          title: 'Weekly quota reached',
          message: nextSlot
            ? `You have reached your 7-day claim limit. Next slot opens on ${nextSlot}.`
            : 'You have reached your 7-day claim limit.',
          actionLabel: 'View your claims',
          actionTo: '/me/claims',
          requestId: apiErr.requestId,
        };
      }
      case 'HOLD_EXPIRED':
        return {
          title: 'Hold expired',
          message: 'Your 10-minute hold expired before confirmation.',
          actionLabel: 'Back to drops',
          actionTo: '/',
          requestId: apiErr.requestId,
        };
      case 'NOT_DROPPED_YET':
        return {
          title: 'Not dropped yet',
          message: 'This component has not reached its scheduled drop time yet. Wait for the countdown or browse live drops.',
          actionLabel: 'Browse live drops',
          actionTo: '/',
          requestId: apiErr.requestId,
        };
      default:
        return {
          title: 'Request failed',
          message: `${apiErr.message || 'An unexpected error occurred.'}${reqSuffix}`,
          requestId: apiErr.requestId,
        };
    }
  }

  return {
    title: 'Network error',
    message: 'Could not reach the server. Check your connection and try again.',
  };
}
