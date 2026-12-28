import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, registerTokenListener, setAuthTokens } from '../lib/api';
import type { AuthUser } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  login: (email: string, password: string) => Promise<AuthUser>;
  loginWithGoogle: (idToken: string) => Promise<AuthUser>;
  setSession: (user: AuthUser, accessToken: string, refreshToken: string) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  useEffect(() => {
    registerTokenListener((acc) => {
      setAccessToken(acc);
      if (!acc) setUser(null);
    });
  }, []);

  const setSession = useCallback((nextUser: AuthUser, acc: string, ref: string) => {
    setAuthTokens(acc, ref);
    setAccessToken(acc);
    setUser(nextUser);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<{
      user: AuthUser;
      accessToken: string;
      refreshToken: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setSession(data.user, data.accessToken, data.refreshToken);
    return data.user;
  }, [setSession]);

  const loginWithGoogle = useCallback(async (idToken: string) => {
    const data = await apiRequest<{
      user: AuthUser;
      accessToken: string;
      refreshToken: string;
    }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });
    setSession(data.user, data.accessToken, data.refreshToken);
    return data.user;
  }, [setSession]);

  const refreshUser = useCallback(async () => {
    const data = await apiRequest<{ user: AuthUser }>('/auth/me');
    setUser(data.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } catch {
      // ignore logout network edge
    }
    setAuthTokens(null, null);
    setAccessToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, accessToken, login, loginWithGoogle, setSession, refreshUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
