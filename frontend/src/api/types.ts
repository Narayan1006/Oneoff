export type Role = 'MEMBER' | 'ADMIN';

export type ComponentStatus = 'UPCOMING' | 'AVAILABLE' | 'HELD' | 'ACQUIRED';

export type ComponentCategory = 'navbar' | 'footer' | 'hero' | 'card' | 'form' | 'other';

export type ClaimState = 'HELD' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED';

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
  description?: string | null;
  tags?: string[] | null;
  category: ComponentCategory;
  status: ComponentStatus;
  dropAt: string | null;
  countdownSeconds: number | null;
  acquiredBy: string | null;
  previewUrl?: string | null;
  createdAt: string;
}

export interface ComponentPage {
  content: ComponentSummary[];
  page?: number;
  number?: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface ClaimResponse {
  id: string;
  componentId: string;
  userId: string;
  state: ClaimState;
  expiresAt: string;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
}

export interface ConfirmResult {
  claim: ClaimResponse;
  idempotentReplay: boolean;
}

export interface QuotaResponse {
  used: number;
  limit: number;
  nextSlotOpensAt: string | null;
  activeHold: {
    id: string;
    componentId: string;
    expiresAt: string;
  } | null;
}

export interface OwnedComponentSummary {
  id: string;
  title: string;
  category: string;
  version: number;
  createdAt: string;
  downloadCount: number;
  licenseId: string | null;
}

export interface UploadMetadataRequest {
  title: string;
  description: string;
  tags: string[];
  category: ComponentCategory;
  dropAt: string | null;
}

export interface EditMetadataRequest {
  title: string;
  description: string;
  tags: string[];
  category: ComponentCategory;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  requestId?: string;
  timestamp?: string;
  details?: Record<string, unknown>;
}
