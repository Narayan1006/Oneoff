import { createContext, useContext } from 'react';
import type { LoginRequest, MeResponse, QuotaResponse, RegisterRequest } from '../api/types';

export interface AuthContextValue {
  user: MeResponse | null;
  quota: QuotaResponse | null;
  isLoading: boolean;
  sessionExpired: boolean;
  dismissSessionExpired(): void;
  login(payload: LoginRequest): Promise<MeResponse>;
  register(payload: RegisterRequest): Promise<MeResponse>;
  logout(): Promise<void>;
  refreshQuota(signal?: AbortSignal): Promise<QuotaResponse | null>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
