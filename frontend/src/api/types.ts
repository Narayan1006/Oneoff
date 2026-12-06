export type Role = 'MEMBER' | 'ADMIN';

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

export interface ApiErrorBody {
  code: string;
  message: string;
  requestId?: string;
  timestamp?: string;
  details?: Record<string, unknown>;
}
