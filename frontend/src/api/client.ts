import { syncServerOffsetFromDateHeader } from './serverTime';
import type {
  ApiErrorBody,
  ClaimResponse,
  ComponentCategory,
  ComponentPage,
  ComponentStatus,
  ComponentSummary,
  ConfirmResult,
  LoginRequest,
  MeResponse,
  OwnedComponentSummary,
  QuotaResponse,
  RegisterRequest,
  TokenResponse,
  UploadMetadataRequest,
  EditMetadataRequest,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
    retryAfterSeconds?: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.retryAfterSeconds = retryAfterSeconds;
    this.details = details;
  }
}

export interface TokenStore {
  getAccessToken(): string | null;
  setTokens(tokens: TokenResponse): void;
  clear(): void;
}

/**
 * Pure in-memory access token store. Never writes tokens to
 * localStorage or sessionStorage; refresh tokens live in HttpOnly cookies.
 */
export function createInMemoryTokenStore(initial?: TokenResponse): TokenStore {
  let current: TokenResponse | null = initial ?? null;
  return {
    getAccessToken: () => current?.accessToken ?? null,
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

export interface DownloadResult {
  filename: string;
  blob: Blob;
}

export function extractFilenameFromContentDisposition(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback;
  const match = /filename="([^"]+)"/i.exec(header);
  if (match && match[1]) {
    const clean = match[1].replace(/[^a-zA-Z0-9._-]/g, '');
    if (clean) return clean;
  }
  return fallback;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly tokenStore: TokenStore;
  private readonly fetchImpl: typeof fetch;
  private refreshInFlight: Promise<string | null> | null = null;
  private onAuthFailure?: () => void;

  constructor(
    baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '',
    tokenStore: TokenStore = inMemoryTokenStore,
    fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.tokenStore = tokenStore;
    this.fetchImpl = fetchImpl;
  }

  setOnAuthFailure(handler: (() => void) | undefined): void {
    this.onAuthFailure = handler;
  }

  getPreviewUrl(previewPathOrUrl: string): string {
    if (previewPathOrUrl.startsWith('http://') || previewPathOrUrl.startsWith('https://')) {
      return previewPathOrUrl;
    }
    return `${this.baseUrl}${previewPathOrUrl}`;
  }

  async requestRaw(
    path: string,
    init: RequestInit = {},
    options: { skipAuth?: boolean; retryOn401?: boolean } = {},
  ): Promise<Response> {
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
      credentials: init.credentials ?? 'include',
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
          credentials: init.credentials ?? 'include',
          headers: retryHeaders,
        });
        syncServerOffsetFromDateHeader(retryRes.headers.get('Date'));
        if (retryRes.status === 401) {
          this.tokenStore.clear();
          this.onAuthFailure?.();
        }
        return retryRes;
      }
      this.onAuthFailure?.();
    }

    return res;
  }

  async request<T>(
    path: string,
    init: RequestInit = {},
    options: { skipAuth?: boolean; retryOn401?: boolean } = {},
  ): Promise<T> {
    const res = await this.requestRaw(path, init, options);
    return this.parseResponse<T>(res);
  }

  async refreshSession(): Promise<boolean> {
    const token = await this.tryRefreshSingleFlight();
    return Boolean(token);
  }

  private async tryRefreshSingleFlight(): Promise<string | null> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = (async () => {
      try {
        const res = await this.fetchImpl(`${this.baseUrl}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-OneOff-Refresh': '1' },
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
    throw await this.buildApiError(res);
  }

  private async buildApiError(res: Response): Promise<ApiError> {
    let body: Partial<ApiErrorBody> = {};
    try {
      body = (await res.json()) as Partial<ApiErrorBody>;
    } catch {
      // non-JSON error body
    }

    const retryHeader = res.headers.get('Retry-After');
    const retryAfterSeconds = retryHeader ? Number.parseInt(retryHeader, 10) : undefined;

    return new ApiError(
      res.status,
      body.code ?? 'HTTP_ERROR',
      body.message ?? `Request failed (${res.status})`,
      body.requestId,
      Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
      body.details,
    );
  }

  async register(payload: RegisterRequest): Promise<TokenResponse> {
    const tokens = await this.request<TokenResponse>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      { skipAuth: true, retryOn401: false },
    );
    this.tokenStore.setTokens(tokens);
    return tokens;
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
    try {
      await this.request<void>(
        '/api/auth/logout',
        {
          method: 'POST',
          headers: { 'X-OneOff-Refresh': '1' },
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
      { skipAuth: !this.tokenStore.getAccessToken(), retryOn401: false },
    );
  }

  getComponent(id: string, signal?: AbortSignal): Promise<ComponentSummary> {
    return this.request<ComponentSummary>(
      `/api/components/${encodeURIComponent(id)}`,
      { signal },
      { skipAuth: !this.tokenStore.getAccessToken(), retryOn401: false },
    );
  }

  getMyQuota(signal?: AbortSignal): Promise<QuotaResponse> {
    return this.request<QuotaResponse>('/api/me/quota', { signal });
  }

  placeHold(componentId: string, signal?: AbortSignal): Promise<ClaimResponse> {
    return this.request<ClaimResponse>(
      `/api/components/${encodeURIComponent(componentId)}/holds`,
      { method: 'POST', signal },
    );
  }

  async confirmClaim(
    claimId: string,
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<ConfirmResult> {
    const res = await this.requestRaw(
      `/api/claims/${encodeURIComponent(claimId)}/confirm`,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        signal,
      },
    );
    const idempotentReplay = res.headers.get('Idempotent-Replay') === 'true';
    const claim = await this.parseResponse<ClaimResponse>(res);
    return { claim, idempotentReplay };
  }

  cancelClaim(claimId: string, signal?: AbortSignal): Promise<ClaimResponse> {
    return this.request<ClaimResponse>(
      `/api/claims/${encodeURIComponent(claimId)}`,
      { method: 'DELETE', signal },
    );
  }

  listMyClaims(signal?: AbortSignal): Promise<ClaimResponse[]> {
    return this.request<ClaimResponse[]>('/api/me/claims', { signal });
  }

  listMyComponents(signal?: AbortSignal): Promise<OwnedComponentSummary[]> {
    return this.request<OwnedComponentSummary[]>('/api/me/components', { signal });
  }

  async downloadComponent(componentId: string, signal?: AbortSignal): Promise<DownloadResult> {
    const res = await this.requestRaw(
      `/api/me/components/${encodeURIComponent(componentId)}/download`,
      { method: 'GET', signal },
    );
    if (!res.ok) {
      throw await this.buildApiError(res);
    }
    const filename = extractFilenameFromContentDisposition(
      res.headers.get('Content-Disposition'),
      `component-${componentId}.zip`,
    );
    const blob = await res.blob();
    return { filename, blob };
  }

  uploadComponent(
    metadata: UploadMetadataRequest,
    zipFile: File,
    imageFile: File,
    signal?: AbortSignal,
  ): Promise<ComponentSummary> {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('zip', zipFile);
    form.append('image', imageFile);
    return this.request<ComponentSummary>('/api/admin/components', {
      method: 'POST',
      body: form,
      signal,
    });
  }

  editComponentMetadata(
    id: string,
    metadata: EditMetadataRequest,
    signal?: AbortSignal,
  ): Promise<ComponentSummary> {
    return this.request<ComponentSummary>(`/api/admin/components/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(metadata),
      signal,
    });
  }

  replaceComponentFiles(
    id: string,
    zipFile: File | null,
    imageFile: File | null,
    signal?: AbortSignal,
  ): Promise<ComponentSummary> {
    const form = new FormData();
    if (zipFile) form.append('zip', zipFile);
    if (imageFile) form.append('image', imageFile);
    return this.request<ComponentSummary>(`/api/admin/components/${encodeURIComponent(id)}/files`, {
      method: 'PUT',
      body: form,
      signal,
    });
  }

  deleteComponent(id: string, signal?: AbortSignal): Promise<void> {
    return this.request<void>(`/api/admin/components/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      signal,
    });
  }

  getAdminSchedule(signal?: AbortSignal): Promise<ComponentSummary[]> {
    return this.request<ComponentSummary[]>('/api/admin/schedule', { signal });
  }

  scheduleComponent(id: string, dropAtIso: string, signal?: AbortSignal): Promise<ComponentSummary> {
    return this.request<ComponentSummary>(`/api/admin/components/${encodeURIComponent(id)}/schedule`, {
      method: 'PUT',
      body: JSON.stringify({ dropAt: dropAtIso }),
      signal,
    });
  }

  autoAssignSchedule(signal?: AbortSignal): Promise<ComponentSummary[]> {
    return this.request<ComponentSummary[]>('/api/admin/schedule/auto-assign', {
      method: 'POST',
      signal,
    });
  }
}

export const apiClient = new ApiClient();
