import { syncServerOffsetFromDateHeader } from './serverTime';
import type {
  ApiErrorBody,
  ComponentCategory,
  ComponentPage,
  ComponentStatus,
  ComponentSummary,
  LoginRequest,
  MeResponse,
  QuotaResponse,
  RegisterRequest,
  RegisterResponse,
  TokenResponse,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface TokenStore {
  getAccessToken(): string | null;
  getRefreshToken(): string | null;
  setTokens(tokens: TokenResponse): void;
  clear(): void;
}

/**
 * Pure in-memory token store. Never writes access or refresh tokens to
 * localStorage or sessionStorage.
 */
export function createInMemoryTokenStore(initial?: TokenResponse): TokenStore {
  let current: TokenResponse | null = initial ?? null;
  return {
    getAccessToken: () => current?.accessToken ?? null,
    getRefreshToken: () => current?.refreshToken ?? null,
    setTokens: (tokens) => {
      current = tokens;
    },
    clear: () => {
      current = null;
    },
  };
}

export const inMemoryTokenStore: TokenStore = createInMemoryTokenStore();

export interface ListComponentsParams {
  status?: ComponentStatus | '';
  category?: ComponentCategory | '';
  page?: number;
  size?: number;
  signal?: AbortSignal;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly tokenStore: TokenStore;
  private readonly fetchImpl: typeof fetch;
  private refreshInFlight: Promise<string | null> | null = null;

  constructor(
    baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '',
    tokenStore: TokenStore = inMemoryTokenStore,
    fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.tokenStore = tokenStore;
    this.fetchImpl = fetchImpl;
  }

  getPreviewUrl(previewPathOrUrl: string): string {
    if (previewPathOrUrl.startsWith('http://') || previewPathOrUrl.startsWith('https://')) {
      return previewPathOrUrl;
    }
    return `${this.baseUrl}${previewPathOrUrl}`;
  }

  async request<T>(
    path: string,
    init: RequestInit = {},
    options: { skipAuth?: boolean; retryOn401?: boolean } = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    if (!options.skipAuth) {
      const token = this.tokenStore.getAccessToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });
    syncServerOffsetFromDateHeader(res.headers.get('Date'));

    if (res.status === 401 && !options.skipAuth && options.retryOn401 !== false) {
      const refreshedAccess = await this.tryRefreshSingleFlight();
      if (refreshedAccess) {
        const retryHeaders = new Headers(init.headers);
        if (!retryHeaders.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
          retryHeaders.set('Content-Type', 'application/json');
        }
        retryHeaders.set('Authorization', `Bearer ${refreshedAccess}`);
        const retryRes = await this.fetchImpl(`${this.baseUrl}${path}`, {
          ...init,
          headers: retryHeaders,
        });
        syncServerOffsetFromDateHeader(retryRes.headers.get('Date'));
        return this.parseResponse<T>(retryRes);
      }
    }

    return this.parseResponse<T>(res);
  }

  private async tryRefreshSingleFlight(): Promise<string | null> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }
    const refreshToken = this.tokenStore.getRefreshToken();
    if (!refreshToken) {
      return null;
    }

    this.refreshInFlight = (async () => {
      try {
        const res = await this.fetchImpl(`${this.baseUrl}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        syncServerOffsetFromDateHeader(res.headers.get('Date'));
        if (!res.ok) {
          this.tokenStore.clear();
          return null;
        }
        const pair = (await res.json()) as TokenResponse;
        this.tokenStore.setTokens(pair);
        return pair.accessToken;
      } catch {
        this.tokenStore.clear();
        return null;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  private async parseResponse<T>(res: Response): Promise<T> {
    if (res.ok) {
      if (res.status === 204) {
        return undefined as T;
      }
      const text = await res.text();
      return (text ? JSON.parse(text) : undefined) as T;
    }

    let body: Partial<ApiErrorBody> = {};
    try {
      body = (await res.json()) as Partial<ApiErrorBody>;
    } catch {
      // non-JSON error body
    }

    const retryHeader = res.headers.get('Retry-After');
    const retryAfterSeconds = retryHeader ? Number.parseInt(retryHeader, 10) : undefined;

    throw new ApiError(
      res.status,
      body.code ?? 'HTTP_ERROR',
      body.message ?? `Request failed (${res.status})`,
      body.requestId,
      Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
    );
  }

  register(payload: RegisterRequest): Promise<RegisterResponse> {
    return this.request<RegisterResponse>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      { skipAuth: true, retryOn401: false },
    );
  }

  async login(payload: LoginRequest): Promise<TokenResponse> {
    const tokens = await this.request<TokenResponse>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      { skipAuth: true, retryOn401: false },
    );
    this.tokenStore.setTokens(tokens);
    return tokens;
  }

  async logout(): Promise<void> {
    const refreshToken = this.tokenStore.getRefreshToken();
    try {
      await this.request<void>(
        '/api/auth/logout',
        {
          method: 'POST',
          body: JSON.stringify({ refreshToken }),
        },
        { retryOn401: false },
      );
    } finally {
      this.tokenStore.clear();
    }
  }

  me(signal?: AbortSignal): Promise<MeResponse> {
    return this.request<MeResponse>('/api/me', { signal });
  }

  listComponents(params: ListComponentsParams = {}): Promise<ComponentPage> {
    const search = new URLSearchParams();
    if (params.status) search.set('status', params.status);
    if (params.category) search.set('category', params.category);
    if (typeof params.page === 'number') search.set('page', String(params.page));
    if (typeof params.size === 'number') search.set('size', String(Math.min(50, Math.max(1, params.size))));
    const qs = search.toString();
    return this.request<ComponentPage>(
      `/api/components${qs ? `?${qs}` : ''}`,
      { signal: params.signal },
      { skipAuth: true, retryOn401: false },
    );
  }

  getComponent(id: string, signal?: AbortSignal): Promise<ComponentSummary> {
    return this.request<ComponentSummary>(
      `/api/components/${encodeURIComponent(id)}`,
      { signal },
      { skipAuth: true, retryOn401: false },
    );
  }

  getMyQuota(signal?: AbortSignal): Promise<QuotaResponse> {
    return this.request<QuotaResponse>('/api/me/quota', { signal });
  }
}

export const apiClient = new ApiClient();
