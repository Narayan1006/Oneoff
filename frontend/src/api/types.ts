export type Role = 'MEMBER' | 'ADMIN';

export type ComponentStatus = 'UPCOMING' | 'AVAILABLE' | 'HELD' | 'ACQUIRED';

export type ComponentCategory = 'navbar' | 'footer' | 'hero' | 'card' | 'form' | 'other';

export interface RegisterRequest {
  email: string;
  handle: string;
  password: string;
}

export interface RegisterResponse {
  id: string;
  email: string;
  handle: string;
  role: Role;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresInSeconds: number;
}

export interface MeResponse {
  id: string;
  handle: string;
  role: Role;
}

export interface ComponentSummary {
  id: string;
  title: string;
  description: string;
  tags: string[];
  category: ComponentCategory;
  status: ComponentStatus;
  dropAt: string | null;
  countdownSeconds: number | null;
  acquiredBy: string | null;
  previewUrl: string;
  createdAt: string;
}

export interface ComponentPage {
  content: ComponentSummary[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface QuotaResponse {
  used: number;
  limit: number;
  nextSlotOpensAt: string | null;
  activeHold: {
    claimId: string;
    componentId: string;
    expiresAt: string;
  } | null;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  requestId?: string;
  timestamp?: string;
  details?: Record<string, unknown>;
}
