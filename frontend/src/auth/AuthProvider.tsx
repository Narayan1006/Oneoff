import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiClient, inMemoryTokenStore, type ApiClient, type TokenStore } from '../api/client';
import type { LoginRequest, MeResponse, RegisterRequest } from '../api/types';
import { AuthContext } from './authContext';

interface AuthProviderProps {
  children: ReactNode;
  client?: ApiClient;
  tokenStore?: TokenStore;
}

export function AuthProvider({
  children,
  client = apiClient,
  tokenStore = inMemoryTokenStore,
}: AuthProviderProps) {
  const [user, setUser] = useState<MeResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(tokenStore.getAccessToken()));

  useEffect(() => {
    if (!tokenStore.getAccessToken()) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    client
      .me()
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => {
        tokenStore.clear();
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, tokenStore]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      await client.login(payload);
      const me = await client.me();
      setUser(me);
      return me;
    },
    [client],
  );

  const register = useCallback(
    async (payload: RegisterRequest) => {
      await client.register(payload);
      await client.login({ email: payload.email, password: payload.password });
      const me = await client.me();
      setUser(me);
      return me;
    },
    [client],
  );

  const logout = useCallback(async () => {
    try {
      await client.logout();
    } finally {
      setUser(null);
    }
  }, [client]);

  const value = useMemo(
    () => ({ user, isLoading, login, register, logout }),
    [user, isLoading, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
