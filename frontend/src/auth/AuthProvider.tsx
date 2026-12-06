import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiClient, inMemoryTokenStore, type ApiClient, type TokenStore } from '../api/client';
import type { LoginRequest, MeResponse, QuotaResponse, RegisterRequest } from '../api/types';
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
  const [quota, setQuota] = useState<QuotaResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(tokenStore.getAccessToken()));

  const refreshQuota = useCallback(
    async (signal?: AbortSignal): Promise<QuotaResponse | null> => {
      if (!tokenStore.getAccessToken()) {
        setQuota(null);
        return null;
      }
      try {
        const q = await client.getMyQuota(signal);
        setQuota(q);
        return q;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        return null;
      }
    },
    [client, tokenStore],
  );

  useEffect(() => {
    client.setOnAuthFailure(() => {
      setUser(null);
      setQuota(null);
    });
    return () => {
      client.setOnAuthFailure(undefined);
    };
  }, [client]);

  useEffect(() => {
    if (!tokenStore.getAccessToken()) {
      setIsLoading(false);
      return;
    }
    const controller = new AbortController();
    client
      .me(controller.signal)
      .then(async (me) => {
        if (controller.signal.aborted) return;
        setUser(me);
        await refreshQuota(controller.signal);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        tokenStore.clear();
        setUser(null);
        setQuota(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [client, tokenStore, refreshQuota]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      await client.login(payload);
      const me = await client.me();
      setUser(me);
      await refreshQuota();
      return me;
    },
    [client, refreshQuota],
  );

  const register = useCallback(
    async (payload: RegisterRequest) => {
      await client.register(payload);
      await client.login({ email: payload.email, password: payload.password });
      const me = await client.me();
      setUser(me);
      await refreshQuota();
      return me;
    },
    [client, refreshQuota],
  );

  const logout = useCallback(async () => {
    try {
      await client.logout();
    } finally {
      setUser(null);
      setQuota(null);
    }
  }, [client]);

  const value = useMemo(
    () => ({ user, quota, isLoading, login, register, logout, refreshQuota }),
    [user, quota, isLoading, login, register, logout, refreshQuota],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
